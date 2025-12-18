use crate::liquid_staking::LiquidStaking;
use odra::host::{Deployer, HostRef, NoArgs};
use odra::casper_types::{U256, U512};

#[test]
fn test_staking() {
    let env = odra_test::env();
    let contract = LiquidStaking::deploy(&env, NoArgs);
    
    // Stake 1000 CSPR
    env.set_caller(env.get_account(0));
    contract.with_tokens(U512::from(1000)).stake();

    // Check balance (1:1 initially)
    assert_eq!(contract.balance_of(env.get_account(0)), U256::from(1000));
}

#[test]
fn test_unstaking() {
    let env = odra_test::env();
    let mut contract = LiquidStaking::deploy(&env, NoArgs);
    
    env.set_caller(env.get_account(0));
    contract.with_tokens(U512::from(1000)).stake();

    contract.unstake(U256::from(500));
    assert_eq!(contract.balance_of(env.get_account(0)), U256::from(500));
    
    let req = contract.get_unstake_request(env.get_account(0)).unwrap();
    assert_eq!(req.amount, U256::from(500));
}

#[test]
fn test_rewards() {
    let env = odra_test::env();
    let mut contract = LiquidStaking::deploy(&env, NoArgs);
    
    env.set_caller(env.get_account(0));
    contract.with_tokens(U512::from(1000)).stake();
    
    // Advance time by 100 seconds
    env.advance_block_time(100);
    
    // Update rewards manually or via interaction
    contract.update_rewards();
    
    let rate = contract.get_exchange_rate();
    // Default reward rate is 100 * 1e18 per second (very high for testing relative to 1e18 base)
    // Actually, in the code:
    // reward_rate = 100 (U256)
    // growth = 100 * 100 = 10000
    // growth_factor = 1e18 + 10000 ≈ 1e18
    // So the increase is small but non-zero.
    
    assert!(rate > U256::from(1_000_000_000_000_000_000u64));
    
    // Stake more, should get less lCSPR because rate > 1.0
    contract.with_tokens(U512::from(1000)).stake();
    
    // First stake: 1000 CSPR -> 1000 lCSPR
    // New rate > 1.0. 1000 CSPR -> < 1000 lCSPR
    let balance = contract.balance_of(env.get_account(0));
    assert!(balance < U256::from(2000));
}

#[test]
fn test_withdraw() {
    let env = odra_test::env();
    let mut contract = LiquidStaking::deploy(&env, NoArgs);
    
    env.set_caller(env.get_account(0));
    contract.with_tokens(U512::from(1000)).stake();
    
    contract.unstake(U256::from(500));
    
    // Cooldown is 1000 seconds
    env.advance_block_time(1001);
    
    contract.withdraw();
    
    // Unstake request should be cleared
    let req = contract.get_unstake_request(env.get_account(0)).unwrap();
    assert_eq!(req.amount, U256::zero());
}
