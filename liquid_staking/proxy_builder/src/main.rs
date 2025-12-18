// #![no_std]
// #![no_main]

// extern crate alloc;

// use casper_contract::{
//     contract_api::{runtime, system, account},
//     unwrap_or_revert::UnwrapOrRevert,
// };
// use casper_types::{runtime_args, ContractHash, RuntimeArgs, U512};
// use alloc::string::String;

// #[global_allocator]
// static ALLOC: wee_alloc::WeeAlloc = wee_alloc::WeeAlloc::INIT;

// #[panic_handler]
// fn panic(_info: &core::panic::PanicInfo) -> ! {
//     runtime::revert(casper_types::ApiError::None)
// }

// #[no_mangle]
// pub extern "C" fn call() {
//     let contract_hash: ContractHash = runtime::get_named_arg("contract_hash");
//     let amount: U512 = runtime::get_named_arg("amount");
//     let entry_point: String = runtime::get_named_arg("entry_point");

//     let temp_purse = system::create_purse();
//     let main_purse = account::get_main_purse();
    
//     system::transfer_from_purse_to_purse(main_purse, temp_purse, amount, None)
//         .unwrap_or_revert();

//     // Passing "cargo_purse" is the standard practice for Odra/Casper payment handoffs
//     let args = runtime_args! {
//         "cargo_purse" => temp_purse,
//         "amount" => amount 
//     };

//     runtime::call_contract::<()>(contract_hash, &entry_point, args);
// }

#![no_std]
#![no_main]

extern crate alloc;

use alloc::string::String;

use casper_contract::{
    contract_api::{runtime, system, account},
    unwrap_or_revert::UnwrapOrRevert,
};

use casper_types::{runtime_args, ContractHash, RuntimeArgs, U512};

// --------------------------------------------------------
// REQUIRED: Import wee_alloc
// --------------------------------------------------------
use wee_alloc::WeeAlloc;

#[global_allocator]
static ALLOC: WeeAlloc = WeeAlloc::INIT;

// --------------------------------------------------------
// REQUIRED: Panic handler
// --------------------------------------------------------
#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    runtime::revert(casper_types::ApiError::None)
}

// --------------------------------------------------------
// ENTRYPOINT
// --------------------------------------------------------
#[no_mangle]
pub extern "C" fn call() {
    // Must match frontend args
    let contract_hash: ContractHash = runtime::get_named_arg("contract_hash");
    let entry_point: String = runtime::get_named_arg("entry_point");
    let amount: U512 = runtime::get_named_arg("amount");

    // Create temporary purse
    let temp_purse = system::create_purse();
    let main_purse = account::get_main_purse();

    // Move user CSPR → temp purse
    system::transfer_from_purse_to_purse(main_purse, temp_purse, amount, None)
        .unwrap_or_revert();

    // Odra payable pattern
    let args: RuntimeArgs = runtime_args! {
        "cargo_purse" => temp_purse,
        "amount" => amount
    };

    // Forward to real contract
    runtime::call_contract::<()>(contract_hash, &entry_point, args);
}
