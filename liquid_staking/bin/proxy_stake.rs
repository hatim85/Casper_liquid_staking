#![no_std]
#![no_main]

extern crate alloc;

use casper_contract::{
    contract_api::{account, runtime, system},
    unwrap_or_revert::UnwrapOrRevert,
};
use casper_types::{runtime_args, ContractHash, RuntimeArgs, U512};
use alloc::string::String;

#[no_mangle]
pub extern "C" fn call() {
    // 1. Get arguments
    let contract_hash: ContractHash = runtime::get_named_arg("contract_hash");
    let amount: U512 = runtime::get_named_arg("amount");
    let entry_point: String = runtime::get_named_arg("entry_point");

    // 2. Create a temporary purse for payment
    let temp_purse = system::create_purse();

    // 3. Transfer the requested amount to the temporary purse
    system::transfer_from_main_purse(temp_purse, amount, None)
        .unwrap_or_revert();

    // 4. Call the contract
    // Odra's payable attribute usually looks for a named argument named "cargo_purse" (typical convention)
    // or just checks if funds were transferred to the contract package purse (if using call_contract).
    // However, `call_contract` doesn't transfer funds to the contract generally.
    // The standard Casp-79 / Odra V1 pattern is passing a purse.
    // Let's try passing it as "cargo_purse".
    
    let args = runtime_args! {
        "cargo_purse" => temp_purse,
        "amount" => amount // Pass amount as arg too, just in case logic uses it for cross-check
    };

    runtime::call_contract::<()>(contract_hash, &entry_point, args);
}
