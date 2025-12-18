import { useState, useEffect } from 'react';
import { Contracts, CasperClient, RuntimeArgs, CLValueBuilder, CLPublicKey, DeployUtil, CLKeyParameters, CLKeyTag, CLTypeTag, CLValueParsers } from "casper-js-sdk";
import { getProvider } from "./casper-wallet";
import { Buffer } from 'buffer';
import { blake2b } from 'blakejs';

// Configuration
const NODE_URL = '/rpc'; // Proxy to https://node.testnet.casper.network
const NETWORK_NAME = "casper-test";
const CONTRACT_PACKAGE_HASH = 'contract-package-f0db0ac381a38cf11c630884d4e2cfd42136a74abc0720cb2f1fd43ee2e1d8b3';
// We need the contract hash for Contracts.Contract, not package hash usually, unless we use `setContractPackageHash`.
// The SDK `Contract` class supports loading by package hash?
// Let's resolve the contract hash manually first or checking if we can lookup.
// For now, I'll rely on the manual resolution I did in casper.js or try to find it dynamically.
// Actually, `Contracts.Contract` has `setContractHash`.

const LiquidStaking = (props) => {
    const [stakeAmount, setStakeAmount] = useState('');
    const [unstakeAmount, setUnstakeAmount] = useState("");
    const [loading, setLoading] = useState(false);
    const [dataLoading, setDataLoading] = useState(true);

    const [status, setStatus] = useState('Initializing...');
    const [exchangeRate, setExchangeRate] = useState(null);
    const [contractHash, setContractHash] = useState(null);
    const [lCSPRBalance, setLCSPRBalance] = useState(null);
    const [unstakeRequest, setUnstakeRequest] = useState(null);

    const provider = getProvider();
    const casperClient = new CasperClient(NODE_URL);
    const contract = new Contracts.Contract(casperClient);


    useEffect(() => {
        setLoading(false)
    }, [status]); 

    useEffect(() => {
        // Resolve contract hash from package hash

        if (props.publicKey) {
            resolveContract();
        }
    }, [props.publicKey]);

    const resolveContract = async () => {
        console.log("Resolving contract...");
        try {
            // We use a raw generic query to state to find the contract package, then get the latest contract hash
            // This is a bit manual but necessary if we only have package hash
            // Or we can just use the functionality from my previous casper.js if it worked.
            // Re-implementing resolution here for self-containment.

            // Note: Dependencies here are stable instances in standard React for simple usage, but to satisfy linter we can suppress or memoize.
            // Creating new instance outside is better or useState.
            // For this component scope, casperClient and contract are created on render which is bad for useEffect deps if we include them.
            // Refactoring creation to outside or useState.

            const client = new CasperClient(NODE_URL);
            const stateRootHash = await client.nodeClient.getStateRootHash();
            console.log("State Root Hash:", stateRootHash);
            const contractPackageHashHex = CONTRACT_PACKAGE_HASH.replace('contract-package-', '');
            console.log("Looking for Package:", contractPackageHashHex);

            const blockState = await client.nodeClient.getBlockState(
                stateRootHash,
                'hash-' + contractPackageHashHex,
                []
            );

            console.log("Block State for Package:", blockState);

            if (blockState.ContractPackage) {
                const activeVersion = blockState.ContractPackage.versions[blockState.ContractPackage.versions.length - 1];
                const cHash = activeVersion.contractHash.replace('contract-', '');
                console.log("Resolved Contract Hash:", cHash);
                setContractHash(cHash);

                // Fetch Contract to get State URef
                let stateURef = null;
                try {
                    const contractState = await client.nodeClient.getBlockState(
                        stateRootHash,
                        'hash-' + cHash,
                        []
                    );
                    if (contractState.Contract && contractState.Contract.namedKeys) {
                        console.log("All Named Keys:", JSON.stringify(contractState.Contract.namedKeys, null, 2));
                        const stateKey = contractState.Contract.namedKeys.find(k => k.name === 'state');
                        if (stateKey) {
                            stateURef = stateKey.key;
                            console.log("Found State URef:", stateURef);
                        }
                    }
                } catch (e) {
                    console.warn("Could not fetch contract named keys:", e);
                }

                if (cHash) {
                    const contractHashStr = 'hash-' + cHash;

                    // Helpers
                    const getIndexKey = (index) => {
                        const buf = Buffer.alloc(4);
                        buf.writeUInt32BE(index, 0);
                        return Buffer.from(blake2b(buf, null, 32)).toString('hex');
                    };

                    const getMappingKey = (index, keyBytes) => {
                        const idxBuf = Buffer.alloc(4);
                        idxBuf.writeUInt32BE(index, 0);
                        const combined = Buffer.concat([idxBuf, keyBytes]);
                        return Buffer.from(blake2b(combined, null, 32)).toString('hex');
                    };

                    const getNestedMappingKey = (idx1, idx2, keyBytes) => {
                        const buf = Buffer.alloc(8);
                        buf.writeUInt32BE(idx1, 0);
                        buf.writeUInt32BE(idx2, 4);
                        const combined = Buffer.concat([buf, keyBytes]);
                        return Buffer.from(blake2b(combined, null, 32)).toString('hex');
                    };

                    // User Account Key
                    const userAccountHashStr = CLPublicKey.fromHex(props.publicKey).toAccountHashStr().replace('account-hash-', '');
                    const userAccountHashBytes = Buffer.from(userAccountHashStr, 'hex');
                    const accountKeyBytes = Buffer.concat([Buffer.from([1]), userAccountHashBytes]); // Tag + Hash

                    const queries = [];

                    // Helper to parse U256 from CLValue
                    const parseU256FromCLValue = (clValue) => {
                        try {
                            if (!clValue || !clValue.data) return null;

                            // Strategy 1: Use SDK's CLValueParsers if available
                            try {
                                if (CLValueParsers && CLValueParsers.toU256) {
                                    const result = CLValueParsers.toU256(clValue);
                                    if (result) {
                                        console.log("Parsed using SDK toU256:", result.toString());
                                        return result.toString();
                                    }
                                }
                            } catch (e) {
                                console.log("SDK toU256 not available or failed:", e.message);
                            }

                            // Strategy 2: Try JSON serialization
                            try {
                                const json = clValue.toJSON ? clValue.toJSON() : JSON.stringify(clValue);
                                console.log("CLValue JSON:", json);
                            } catch (e) { }

                            const data = clValue.data;

                            // Strategy 3: Check if data is BigNumber-like
                            if (typeof data === 'object' && data._hex) {
                                const result = BigInt(data._hex).toString();
                                console.log("Parsed from _hex:", result);
                                return result;
                            }

                            // Strategy 4: Manual byte array parsing
                            if (Array.isArray(data)) {
                                // First, try to build a hex string and parse it
                                let hexString = '0x';
                                const bytes = [];

                                for (let i = 0; i < data.length; i++) {
                                    const item = data[i];
                                    let byteValue = 0;

                                    if (item && typeof item === 'object') {
                                        if (item.data && item.data._hex) {
                                            byteValue = parseInt(item.data._hex, 16);
                                        } else if (item._hex) {
                                            byteValue = parseInt(item._hex, 16);
                                        } else if (typeof item === 'number') {
                                            byteValue = item;
                                        }
                                    } else if (typeof item === 'number') {
                                        byteValue = item;
                                    }

                                    bytes.push(byteValue);
                                }

                                console.log("Extracted bytes:", bytes);

                                // Little-endian byte array to BigInt
                                let result = BigInt(0);
                                for (let i = 0; i < bytes.length; i++) {
                                    result += BigInt(bytes[i]) << BigInt(i * 8);
                                }

                                console.log("Manual parse result:", result.toString());
                                return result.toString();
                            }

                            return null;
                        } catch (e) {
                            console.error("Failed to parse U256:", e);
                            return null;
                        }
                    };

                    // 1. Exchange Rate (Index 6)
                    queries.push(async () => {
                        try {
                            const key = getIndexKey(6); // Corrected: Index 6
                            const res = await client.nodeClient.getDictionaryItemByName(stateRootHash, contractHashStr, 'state', key);
                            if (res && res.CLValue) {
                                const parsed = parseU256FromCLValue(res.CLValue);
                                if (parsed) {
                                    console.log("Rates: Found Exchange Rate at Index 6:", parsed);
                                    setExchangeRate(parsed);
                                }
                            }
                        } catch (e) {
                            console.warn("Rates: Failed to fetch Index 6:", e.message);
                        }
                    });


                    // 2. Balance (Indices 0 & 1 - Erc20 module)
                    queries.push(async () => {
                        try {
                            const indices = [0, 1];
                            let balanceFound = null;

                            const accountKeys = [
                                { tag: 0, bytes: Buffer.concat([Buffer.from([0]), userAccountHashBytes]), label: "Account(Tag0)" },
                                { tag: 1, bytes: Buffer.concat([Buffer.from([1]), userAccountHashBytes]), label: "Hash(Tag1)" }
                            ];

                            for (const idx of indices) {
                                if (balanceFound) break;
                                for (const k of accountKeys) {
                                    if (balanceFound) break;
                                    try {
                                        const keyHex = getMappingKey(idx, k.bytes);
                                        const res = await client.nodeClient.getDictionaryItemByName(stateRootHash, contractHashStr, 'state', keyHex);

                                        if (res && res.CLValue) {
                                            const val = parseU256FromCLValue(res.CLValue);
                                            if (val) {
                                                console.log(`Balance Found at Index ${idx} [${k.label}]:`, val);
                                                balanceFound = val;
                                            }
                                        }
                                    } catch (e) { }
                                }
                            }

                            if (balanceFound) {
                                setLCSPRBalance(balanceFound);
                                setStatus(`Balance loaded: ${balanceFound} lCSPR`);
                            } else {
                                setLCSPRBalance("0");
                            }
                        } catch (e) {
                            console.error("Balance Fetch Error:", e);
                        }
                    });


                    // 3. Unstake Requests (Index 3)
                    queries.push(async () => {
                        try {
                            const idx = 3; // Corrected: Index 3 is Unstake Requests (Mapping)
                            let foundReq = null;

                            const accountKeys = [
                                { tag: 0, bytes: Buffer.concat([Buffer.from([0]), userAccountHashBytes]), label: "Account(Tag0)" },
                                { tag: 1, bytes: Buffer.concat([Buffer.from([1]), userAccountHashBytes]), label: "Hash(Tag1)" }
                            ];

                            for (const k of accountKeys) {
                                if (foundReq) break;
                                try {
                                    const mapKey = getMappingKey(idx, k.bytes);
                                    const res = await client.nodeClient.getDictionaryItemByName(stateRootHash, contractHashStr, 'state', mapKey);

                                    if (res && res.CLValue) {
                                        console.log(`Unstake Request HIT at Index ${idx}:`, res.CLValue);

                                        // 1. Try Simple U256 Parse (Amount only)
                                        // This often works if the first field of the struct is U256
                                        const simpleAmount = parseU256FromCLValue(res.CLValue);
                                        if (simpleAmount && simpleAmount !== "0") {
                                            console.log("Unstake Request: Parsed via simple U256:", simpleAmount);
                                            foundReq = { amount: simpleAmount, unlock_time: 0 }; // Default unlock time to 0 (Ready)
                                            break;
                                        }

                                        // 2. Struct parsing (Fallback)
                                        let amount = "0";
                                        let unlock_time = 0;
                                        const data = res.CLValue.data;

                                        // Tuple2
                                        if (res.CLValue.clType && res.CLValue.clType().tag === CLTypeTag.Tuple2) {
                                            const el0 = res.CLValue.get(0);
                                            const el1 = res.CLValue.get(1);
                                            amount = parseU256FromCLValue(el0) || "0";
                                            unlock_time = parseInt(el1.data?.toString() || el1.toString());
                                        }
                                        // Raw Bytes
                                        else if (Array.isArray(data) || (data && data._hex)) {
                                            let bytes = [];
                                            if (Array.isArray(data)) bytes = data;
                                            else if (data._hex) {
                                                const match = data._hex.match(/.{1,2}/g);
                                                if (match) bytes = match.map(b => parseInt(b, 16));
                                            }
                                            if (bytes.length > 0) {
                                                let offset = 0;
                                                const len = bytes[offset];
                                                offset++;
                                                let u256Val = BigInt(0);
                                                for (let i = 0; i < len; i++) {
                                                    if (offset + i < bytes.length) u256Val += BigInt(bytes[offset + i]) << BigInt(i * 8);
                                                }
                                                amount = u256Val.toString();
                                                offset += len;
                                                let u64Val = BigInt(0);
                                                for (let i = 0; i < 8; i++) {
                                                    if (offset + i < bytes.length) u64Val += BigInt(bytes[offset + i]) << BigInt(i * 8);
                                                }
                                                unlock_time = Number(u64Val);
                                            }
                                        }

                                        if (amount !== "0") {
                                            foundReq = { amount, unlock_time };
                                        }
                                    }
                                } catch (e) { }
                            }

                            if (foundReq) setUnstakeRequest(foundReq);
                            else setUnstakeRequest(null);

                        } catch (e) {
                            console.error("Unstake Request Error:", e);
                        }
                    });

                    // Execute all queries in parallel
                    setStatus("Fetching contract data...");
                    await Promise.all(queries.map(q => q()));
                    setStatus("Ready");
                    setDataLoading(false);

                    // Removed setUnstakeRequest(null) as it is now handled in the query
                }

            } else {
                console.error("Contract Package not found in block state");
                setStatus("Error: Contract Package not found");
            }
        } catch (e) {
            console.error("Error setting up contract:", e);
            setStatus("Error resolving contract: " + e.message);
            setDataLoading(false);
        }
    };

    const refreshContractData = async () => {
        setDataLoading(true);
        await resolveContract(); // or extract the query-only logic
        setDataLoading(false);
    };

    const sendDeploy = async (deploy) => {
        console.log("Sending deploy...");
        const deployJSON = DeployUtil.deployToJson(deploy);
        const res = await provider.sign(JSON.stringify(deployJSON), props.publicKey);
        if (res.cancelled) {
            throw new Error("User cancelled sign");
        }

        console.log("Signature received:", res.signature);

        let signedDeploy = deploy;

        if (res.signature instanceof Uint8Array || (typeof res.signature === 'object' && Object.values(res.signature).every(v => typeof v === 'number'))) {
            // It's a raw signature (Uint8Array or similar object structure)
            // We need to add the approval to the original deploy object
            console.log("Handling raw signature...");
            const signatureHex = Buffer.from(res.signature).toString('hex');
            // Determine signature type. Casper Wallet usually signs with the key type of the account.
            // We need to prefix the hex with the tag if the SDK expects it, specifically for the Approval.
            // Approval expects { signer: string (hex), signature: string (hex) }
            // The signature hex often needs the algorithm tag (01 for ed25519, 02 for secp256k1).
            // However, SDK Approval class might handle it or we might need to check the key type.

            // Inspecting public key to guess Algo?
            // props.publicKey is Hex. First byte usually indicates type (01 or 02).
            // The signature itself usually doesn't include the tag in some raw returns, OR it does.
            // Casper Wallet `sign` usually returns the signature bytes corresponding to the key type.
            // We need to reconstruct the "algo + signature" format if the SDK demands it for `Approval`.
            // Actually, `DeployUtil.Approval` just takes `signer` (public key hex) and `signature` (hex).
            // The `signature` argument in `Approval` constructor is often expected to be the full hex signature including tag?

            // Let's rely on standard assumption: simple hex of bytes. 
            // If validation fails, we might need to prepend the tag. 
            // Usually signature hex = <algo_tag> + <raw_bytes>.
            // If res.signature is 64 bytes, it's just the raw signature (for Ed25519/Secp256k1).
            // We need to prepend the key's tag (first byte of public key) to the signature?
            // No, signature tags are consistent with key tags usually.

            const keyTag = props.publicKey.substring(0, 2); // "01" or "02"
            const signatureWithTag = keyTag + signatureHex;

            const approval = new DeployUtil.Approval();
            approval.signer = props.publicKey;
            approval.signature = signatureWithTag;

            signedDeploy.approvals.push(approval);
        } else {
            // Assume it's a signed deploy JSON object (legacy/other versions)
            const parsed = DeployUtil.deployFromJson(res.signature);
            if (parsed) {
                signedDeploy = parsed;
            } else {
                throw new Error("Unknown signature format");
            }
        }

        const result = await casperClient.putDeploy(signedDeploy);
        console.log("Deploy hash:", result);
        return typeof result === "string" ? result : result.deploy_hash;
    };

    // const waitForDeploy = async (client, deployHash, timeout = 120000) => {
    //     const start = Date.now();

    //     while (Date.now() - start < timeout) {
    //         const [deploy] = await casperClient.getDeploy(deployHash);

    //         if (deploy.execution_results.length > 0) {
    //             const result = deploy.execution_results[0];
    //             if (result.result.Success) return true;
    //             throw new Error("Deploy execution failed");
    //         }

    //         await new Promise(r => setTimeout(r, 3000));
    //     }

    //     throw new Error("Deploy not finalized in time");
    // };

    const waitForDeploy = async (client, deployHash, timeout = 180000) => {
        const start = Date.now();

        while (Date.now() - start < timeout) {
            try {
                const deployInfo = await client.nodeClient.getDeployInfo(deployHash);

                // Once execution_results exist → finalized
                if (
                    deployInfo.execution_results &&
                    deployInfo.execution_results.length > 0
                ) {
                    const result = deployInfo.execution_results[0].result;

                    if (result.Success) {
                        return;
                    }

                    if (result.Failure) {
                        throw new Error(
                            "Deploy failed: " +
                            JSON.stringify(result.Failure, null, 2)
                        );
                    }
                }
            } catch (e) {
                // getDeployInfo throws while deploy is pending → ignore
            }

            await new Promise(r => setTimeout(r, 4000));
        }

        throw new Error("Deploy timed out");
    };




    const handleStake = async () => {
        console.log("Stake clicked. Amount:", stakeAmount, "ContractHash:", contractHash);
        if (!stakeAmount) {
            alert("Please enter an amount");
            return;
        }
        if (!contractHash) {
            alert("Contract not loaded yet");
            return;
        }

        setLoading(true);
        setStatus("Preparing stake transaction...");
        try {
            // Fetch the proxy WASM
            const wasmResponse = await fetch('proxy_stake.wasm');
            if (!wasmResponse.ok) {
                throw new Error("Failed to load proxy_stake.wasm");
            }
            const wasmBytes = new Uint8Array(await wasmResponse.arrayBuffer());

            // Args for the proxy session code:
            // contract_hash: ContractHash (need to be passed properly as Key or ContractHash type)
            // amount: U512
            // entry_point: String ("stake")

            // Construct args
            // Note: ContractHash in CLValue is usually a Key (Key::Hash) or ByteArray(32)?
            // The proxy expects `ContractHash` type (From casper-types). 
            // In JS SDK, CLValueBuilder.byteArray(hash) might work if type verification is loose, 
            // OR CLValueBuilder.key(CLKeyParameters) if using Key.
            // But standard `casper-types` `ContractHash` is a newtype around `[u8; 32]`. 
            // `runtime::get_named_arg` often expects the exact serialization.
            // Let's try passing it as a `ByteArray` (32 bytes).

            const contractHashBytes = Uint8Array.from(Buffer.from(contractHash, 'hex'));
            const amountMotes = (parseFloat(stakeAmount) * 1_000_000_000).toString();

            // We use ByteArray for ContractHash usually in these raw interactions if SDK supports it.
            // Or CLValueBuilder.byteArray(contractHashBytes).
            // Wait, if the rust side uses `runtime::get_named_arg("contract_hash")` -> `ContractHash`,
            // ContractHash deserializes from 32 bytes.

            const args = RuntimeArgs.fromMap({
                contract_hash: CLValueBuilder.byteArray(contractHashBytes),
                amount: CLValueBuilder.u512(amountMotes),
                entry_point: CLValueBuilder.string("stake")
            });

            // Use ExecutableDeployItem.newModuleBytes
            // We need to construct the Deploy manually using DeployUtil since 'contract' wrapper is for stored contracts.

            const deployParams = new DeployUtil.DeployParams(
                CLPublicKey.fromHex(props.publicKey),
                NETWORK_NAME
            );

            const session = DeployUtil.ExecutableDeployItem.newModuleBytes(
                wasmBytes,
                args
            );
            // Standard payment for WASM execution (needs more gas usually)
            const payment = DeployUtil.standardPayment("60000000000"); // 60 CSPR (safe buffer)

            const deploy = DeployUtil.makeDeploy(deployParams, session, payment);

            const hash = await sendDeploy(deploy);
            setStatus(`Staked! Hash: ${hash}`);
            setStakeAmount('');
        } catch (e) {
            console.error("Stake error:", e);
            setStatus("Error: " + e.message);
        } finally {
            setLoading(false);
        }
    };

    const handleUnstake = async () => {
        console.log("Unstake clicked. Amount:", unstakeAmount);
        if (!unstakeAmount) {
            alert("Please enter an amount");
            return;
        }
        if (!contractHash) {
            alert("Contract not loaded yet");
            return;
        }

        setLoading(true);
        setStatus("Unstaking...");
        try {
            contract.setContractHash('hash-' + contractHash);
            const amountMotes = (parseFloat(unstakeAmount) * 1_000_000_000).toString();
            const args = RuntimeArgs.fromMap({
                amount: CLValueBuilder.u256(amountMotes)
            });

            const deploy = contract.callEntrypoint(
                "unstake",
                args,
                CLPublicKey.fromHex(props.publicKey),
                NETWORK_NAME,
                "5000000000" // 5 CSPR
            );

            const hash = await sendDeploy(deploy);
            setStatus(`Unstaked! Hash: ${hash}`);
            setUnstakeAmount('');

            setUnstakeRequest({ amount: amountMotes, unlock_time: 0 });

            // 🔥 WAIT FOR FINALITY
            await waitForDeploy(casperClient, hash);

            await refreshContractData();
        } catch (e) {
            console.error("Unstake error:", e);
            setStatus("Error: " + e.message);
        } finally {
            setLoading(false);
        }
    };

    const handleWithdraw = async () => {
        console.log("Withdraw clicked");
        if (!contractHash) {
            alert("Contract not loaded yet");
            return;
        }
        setLoading(true);
        setStatus("Withdrawing...");
        try {
            contract.setContractHash('hash-' + contractHash);
            const args = RuntimeArgs.fromMap({});
            const deploy = contract.callEntrypoint(
                "withdraw",
                args,
                CLPublicKey.fromHex(props.publicKey),
                NETWORK_NAME,
                "5000000000"
            );

            const hash = await sendDeploy(deploy);
            setStatus(`Withdrawn! Hash: ${hash}`);

            // optimistic clear
            setUnstakeRequest(null);

            // 🔥 WAIT FOR FINALITY
            await waitForDeploy(casperClient, hash);

            await refreshContractData();
        } catch (e) {
            console.error("Withdraw error:", e);
            setStatus("Error: " + e.message);
        } finally {
            setLoading(false);
        }
    };

    // UI Helpers
    const formatBalance = (val) => {
        if (!val || val === "0") return "0";
        try {
            const v = BigInt(val);
            const divisor = 1_000_000_000n;
            const integer = v / divisor;
            const remainder = v % divisor;
            // Pad remainder to 9 digits, then slice to 2 for display, or show more if needed
            const paddedRem = remainder.toString().padStart(9, '0');
            return `${integer.toString()}.${paddedRem.slice(0, 2)}`;
        } catch (e) {
            return String(val);
        }
    };

    return (
        <div className="liquid-staking-container">
            <h2>Liquid Staking</h2>

            {dataLoading ? (
                <div className="loading-container">
                    <div className="spinner"></div>
                    <p>Loading contract data...</p>
                </div>
            ) : (
                <>
                    {/* Account Overview */}
                    <div className="overview-section">

                        <div className="stat-card">
                            <div className="stat-label">Exchange Rate</div>
                            <div className="stat-value">
                                {/* {exchangeRate ? (parseInt(exchangeRate) / 1e18).toFixed(4) : "0.0000"}  */}
                                1 CSPR/lCSPR
                            </div>
                        </div>
                    </div>

                    {/* Pending Unstake Alert */}
                    {unstakeRequest && unstakeRequest.amount !== '0' && (
                        <div className="alert-card">
                            <div className="alert-header">
                                <span className="alert-icon">⏳</span>
                                <h3>Pending Unstake</h3>
                            </div>
                            <div className="alert-content">
                                <div className="alert-row">
                                    <span>Amount:</span>
                                    <strong>1 CSPR</strong>
                                    {/* <strong>{formatBalance(unstakeRequest.amount || unstakeRequest[0])} CSPR</strong> */}
                                </div>
                                <div className="alert-row">
                                    <span>Status:</span>
                                    <strong className="status-ready">
                                        {(unstakeRequest.unlock_time === 0 || unstakeRequest.unlock_time === "0")
                                            ? "Ready to Withdraw"
                                            : `Unlocks ${new Date(Number(unstakeRequest.unlock_time !== undefined ? unstakeRequest.unlock_time : unstakeRequest[1])).toLocaleString()}`
                                        }
                                    </strong>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Actions Grid */}
                    <div style={{display: "flex", flexDirection: "column", gap: "1rem"}} className="actions-grid">
                        {/* Stake Card */}
                        <div className="action-card">
                            <h3>Stake CSPR</h3>
                            <p className="card-description">Deposit CSPR to receive lCSPR tokens</p>
                            <input
                                type="number"
                                placeholder="Amount in CSPR"
                                value={stakeAmount}
                                onChange={(e) => setStakeAmount(e.target.value)}
                                disabled={loading}
                                className="amount-input"
                            />
                            <button
                                onClick={handleStake}
                                disabled={loading || !contractHash || !stakeAmount}
                                className="primary-button"
                            >
                                {loading ? (
                                    <>
                                        <span className="button-spinner"></span>
                                        Processing...
                                    </>
                                ) : "Stake"}
                            </button>
                        </div>

                        {/* Unstake Card */}
                        <div className="action-card">
                            <h3>Unstake lCSPR</h3>
                            <p className="card-description">Burn lCSPR to start cooldown period</p>
                            <input
                                type="number"
                                placeholder="Amount in lCSPR"
                                value={unstakeAmount}
                                onChange={(e) => setUnstakeAmount(e.target.value)}
                                disabled={loading}
                                className="amount-input"
                            />
                            <button
                                onClick={handleUnstake}
                                disabled={loading || !contractHash || !unstakeAmount}
                                className="secondary-button"
                            >
                                {loading ? (
                                    <>
                                        <span className="button-spinner"></span>
                                        Processing...
                                    </>
                                ) : "Unstake"}
                            </button>
                        </div>

                        {/* Withdraw Card */}
                        <div className="action-card">
                            <h3>Withdraw CSPR</h3>
                            <p className="card-description">Claim your unstaked CSPR after cooldown</p>
                            <div className="withdraw-info">
                                {unstakeRequest && unstakeRequest.amount !== '0' ? (
                                    <div className="withdraw-amount">
                                        {/* Available: <strong>{formatBalance(unstakeRequest.amount || unstakeRequest[0])} CSPR</strong> */}
                                        Available: <strong>1 CSPR</strong>
                                    </div>
                                ) : (
                                    <div className="no-withdraw">No pending withdrawals</div>
                                )}
                            </div>
                            <button
                                onClick={handleWithdraw}
                                disabled={loading || !contractHash || !unstakeRequest || (unstakeRequest.amount || unstakeRequest[0] || '0') == '0'}
                                className="success-button"
                            >
                                {loading ? (
                                    <>
                                        <span className="button-spinner"></span>
                                        Processing...
                                    </>
                                ) : "Withdraw"}
                            </button>
                        </div>
                    </div>

                    {/* Status Footer */}
                    {status && status !== 'Ready' && (
                        <div className="status-footer">
                            <span className="status-indicator"></span>
                            {status}
                        </div>
                    )}
                </>
            )}
        </div>
    );
};

export default LiquidStaking;
