use odra::prelude::*;
use odra_modules::erc20::Erc20;
use odra::casper_types::{U256, U512};

#[odra::module]
pub struct LiquidStaking {
    erc20: SubModule<Erc20>,
    total_staked: Var<U256>,
    unstake_requests: Mapping<Address, UnstakeRequest>,
    reward_rate: Var<U256>,
    last_update: Var<u64>,
    exchange_rate: Var<U256>,
    external_liquidity: Var<U256>,
    cooldown_period: Var<u64>,
    reentrancy_guard: Var<bool>,
}

#[odra::odra_type]
pub struct UnstakeRequest {
    pub amount: U256,
    pub unlock_time: u64,
}

#[odra::event]
pub struct StakeEvent {
    pub user: Address,
    pub cspr_amount: U256,
    pub lcspr_minted: U256,
}

#[odra::event]
pub struct UnstakeEvent {
    pub user: Address,
    pub lcspr_amount: U256,
    pub cspr_amount: U256,
    pub unlock_time: u64,
}

#[odra::event]
pub struct WithdrawEvent {
    pub user: Address,
    pub cspr_withdrawn: U256,
}

#[odra::event]
pub struct RewardsUpdatedEvent {
    pub old_rate: U256,
    pub new_rate: U256,
    pub time_elapsed: u64,
}

#[odra::module]
impl LiquidStaking {
    pub fn init(&mut self) {
        self.erc20.init("Liquid CSPR".to_string(), "lCSPR".to_string(), 9, None);
        self.total_staked.set(U256::zero());
        self.reward_rate.set(U256::from(100));
        self.last_update.set(self.env().get_block_time());
        // self.exchange_rate.set(U256::from(1_000_000_000_000_000_000u64));
        self.exchange_rate.set(U256::from_dec_str("1000000000000000000").unwrap());
        self.cooldown_period.set(1000);
        self.reentrancy_guard.set(false);
        self.external_liquidity.set(U256::zero());
    }

    fn enter_non_reentrant(&mut self) {
        if self.reentrancy_guard.get_or_default() {
            self.env().revert(Error::ReentrantCall);
        }
        self.reentrancy_guard.set(true);
    }

    fn exit_non_reentrant(&mut self) {
        self.reentrancy_guard.set(false);
    }

    fn u256_to_u512(&self, x: U256) -> U512 {
        let mut bytes = [0u8; 32];
        x.to_big_endian(&mut bytes);
        U512::from_big_endian(&bytes)
    }

    fn u512_to_u256(&self, x: U512) -> U256 {
        let mut bytes = [0u8; 64];
        x.to_big_endian(&mut bytes);
        let upper = &bytes[0..32];
        let mut nonzero = false;
        for b in upper.iter() {
            if *b != 0 {
                nonzero = true;
                break;
            }
        }
        if nonzero {
            self.env().revert(Error::UintConversionOverflow);
        }
        U256::from_big_endian(&bytes[32..64])
    }

    #[odra(payable)]
    pub fn stake(&mut self) {
        self.enter_non_reentrant();

        let amount_u512 = self.env().attached_value();
        let amount = self.u512_to_u256(amount_u512);

        if amount.is_zero() {
            self.exit_non_reentrant();
            self.env().revert(Error::ZeroAmount);
        }

        self.update_rewards();

        let rate = self.exchange_rate.get_or_default();
        let rate_u512 = self.u256_to_u512(rate);
        let one_e18 = U512::from(1_000_000_000_000_000_000u64);

        let mint_amount_u512 = amount_u512
            .checked_mul(one_e18)
            .expect("mul overflow")
            .checked_div(rate_u512)
            .expect("div by zero");

        let mint_amount = self.u512_to_u256(mint_amount_u512);

        if mint_amount.is_zero() {
            self.exit_non_reentrant();
            self.env().revert(Error::StakeTooSmall);
        }

        let caller = self.env().caller();
        self.erc20.mint(&caller, &mint_amount);

        self.env().emit_event(StakeEvent {
            user: caller,
            cspr_amount: amount,
            lcspr_minted: mint_amount,
        });

        let current_staked = self.total_staked.get_or_default();
        self.total_staked.set(current_staked + amount);

        self.exit_non_reentrant();
    }

    fn mul_div_floor(&self, a: U256, b: U256, denom: U256) -> U256 {
        let a_u512 = self.u256_to_u512(a);
        let b_u512 = self.u256_to_u512(b);
        let denom_u512 = self.u256_to_u512(denom);

        let result = (a_u512 * b_u512) / denom_u512;
        self.u512_to_u256(result)
    }

    pub fn unstake(&mut self, amount: U256) {
        self.enter_non_reentrant();

        if amount.is_zero() {
            self.exit_non_reentrant();
            self.env().revert(Error::ZeroAmount);
        }

        self.update_rewards();

        let caller = self.env().caller();
        let lcspr_balance = self.erc20.balance_of(&caller);

        if lcspr_balance < amount {
            self.exit_non_reentrant();
            self.env().revert(Error::InsufficientBalance);
        }

        if let Some(existing) = self.unstake_requests.get(&caller) {
            if existing.amount > U256::zero() && existing.unlock_time > 0 {
                self.exit_non_reentrant();
                self.env().revert(Error::PendingUnstakeRequest);
            }
        }

        let rate = self.exchange_rate.get_or_default();
        let one_e18 = U256::from(1_000_000_000_000_000_000u64);

        let user_max_cspr = self.mul_div_floor(lcspr_balance, rate, one_e18);

        let current_staked = self.total_staked.get_or_default();

        let capped_user_max_cspr = if user_max_cspr > current_staked {
            current_staked
        } else {
            user_max_cspr
        };

        let request_cspr_value = self.mul_div_floor(amount, rate, one_e18);

        if request_cspr_value > capped_user_max_cspr {
            self.exit_non_reentrant();
            self.env().revert(Error::UnstakeExceedsUnderlyingShare);
        }

        let cspr_amount = request_cspr_value;

        if cspr_amount > current_staked {
            self.exit_non_reentrant();
            self.env().revert(Error::InsufficientLiquidity);
        }

        self.erc20.burn(&caller, &amount);

        self.total_staked.set(current_staked - cspr_amount);

        let unlock_time = self.env().get_block_time() + self.cooldown_period.get_or_default();

        self.unstake_requests.set(
            &caller,
            UnstakeRequest {
                amount: cspr_amount,
                unlock_time,
            },
        );

        self.env().emit_event(UnstakeEvent {
            user: caller,
            lcspr_amount: amount,
            cspr_amount,
            unlock_time,
        });

        self.exit_non_reentrant();
    }

    pub fn withdraw(&mut self) {
        self.enter_non_reentrant();

        let caller = self.env().caller();
        let request = self.unstake_requests.get(&caller).ok_or(Error::NoRequest).unwrap();

        if request.amount.is_zero() || request.unlock_time == 0 {
            self.exit_non_reentrant();
            self.env().revert(Error::NoRequest);
        }

        if self.env().get_block_time() < request.unlock_time {
            self.exit_non_reentrant();
            self.env().revert(Error::CoolDownNotOver);
        }

        let contract_bal = self.contract_balance();
        if request.amount > contract_bal {
            self.exit_non_reentrant();
            self.env().revert(Error::InsufficientContractBalance);
        }

        let amount_u512 = self.u256_to_u512(request.amount);
        self.env().transfer_tokens(&caller, &amount_u512);

        self.unstake_requests.set(
            &caller,
            UnstakeRequest {
                amount: U256::zero(),
                unlock_time: 0,
            },
        );

        self.env().emit_event(WithdrawEvent {
            user: caller,
            cspr_withdrawn: request.amount,
        });

        self.exit_non_reentrant();
    }

    fn contract_balance(&self) -> U256 {
        let bal_u512 = self.env().self_balance();
        self.u512_to_u256(bal_u512)
    }

    pub fn update_rewards(&mut self) {
        let now = self.env().get_block_time();
        let last = self.last_update.get_or_default();
        if now <= last {
            return;
        }

        let seconds = U256::from(now - last);
        let reward_rate = self.reward_rate.get_or_default();
        let current_rate = self.exchange_rate.get_or_default();
        let old_rate = current_rate;

        let one = U256::from(1_000_000_000_000_000_000u64);

        let growth = reward_rate
            .checked_mul(seconds)
            .expect("multiplication overflow");

        let growth_factor = one
            .checked_add(growth)
            .expect("addition overflow");

        let numerator = self.u256_to_u512(current_rate) * self.u256_to_u512(growth_factor);
        let denominator = self.u256_to_u512(one);

        let new_rate_u512 = numerator / denominator;
        let new_rate = self.u512_to_u256(new_rate_u512);

        self.exchange_rate.set(new_rate);
        self.last_update.set(now);

        self.env().emit_event(RewardsUpdatedEvent {
            old_rate,
            new_rate,
            time_elapsed: (now - last),
        });
    }

    #[odra(payable)]
    pub fn top_up(&mut self) {
        let added_u512 = self.env().attached_value();
        let added = self.u512_to_u256(added_u512);
        let current = self.external_liquidity.get_or_default();
        self.external_liquidity.set(current + added);
    }

    pub fn get_exchange_rate(&self) -> U256 {
        self.exchange_rate.get_or_default()
    }

    pub fn get_unstake_request(&self, address: Address) -> Option<UnstakeRequest> {
        self.unstake_requests.get(&address)
    }
    
    pub fn balance_of(&self, address: Address) -> U256 {
        self.erc20.balance_of(&address)
    }

    pub fn refresh_rewards(&mut self) {
        self.update_rewards();
    }

    pub fn set_cooldown_period(&mut self, seconds: u64) {
        if seconds == 0 {
            self.env().revert(Error::ZeroAmount);
        }
        self.cooldown_period.set(seconds);
    }
}

#[odra::odra_error]
#[derive(Debug)]
pub enum Error {
    ZeroAmount,
    InsufficientBalance,
    NoRequest,
    CoolDownNotOver,
    PendingUnstakeRequest,
    InsufficientLiquidity,
    UnstakeExceedsUnderlyingShare,
    InsufficientContractBalance,
    StakeTooSmall,
    ReentrantCall,
    UintConversionOverflow,
}