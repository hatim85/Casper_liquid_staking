#![cfg_attr(not(test), no_std)]
#![cfg_attr(not(test), no_main)]
extern crate alloc;

pub mod liquid_staking;
#[cfg(test)]
pub mod liquid_staking_tests;