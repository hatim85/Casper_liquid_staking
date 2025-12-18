import { getProvider } from "./casper-wallet";

const Connect = (props) => {
    const connectToWallet = () => {
        const provider = getProvider();
        if (!provider) {
            alert("Casper Wallet extension is not installed!");
            return;
        }

        provider.requestConnection().then(connected => {
            if (!connected) {
                alert("Couldn't connect to wallet");
            } else {
                provider.getActivePublicKey().then(publicKey => {
                    props.setPublicKey(publicKey);
                }).catch(error => {
                    alert(error.message);
                });
            }
        })
            .catch(error => {
                alert(error.message);
            });
    };

    const disconnect = () => {
        const provider = getProvider();
        if (!provider) return;

        provider.disconnectFromSite().then(disconnected => {
            if (disconnected) {
                props.setPublicKey(null);
                alert("Disconnected");
            }
        }).catch(error => {
            alert(error.message);
        });
    };

    if (props.publicKey) {
        return (
            <div className="connect-container">
                <p className="wallet-address">Wallet connected: {props.publicKey.slice(0, 10)}...{props.publicKey.slice(-5)}</p>
                <button onClick={disconnect} className="btn-secondary">Disconnect</button>
            </div>
        )
    }

    return (
        <button onClick={connectToWallet} className="btn-connect">Connect Wallet</button>
    );
}

export default Connect;
