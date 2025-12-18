# Liquid Staking DApp on Casper Network

## Overview
This project is a **Liquid Staking Decentralized Application (DApp)** built on the **Casper Network**. It allows users to stake their **CSPR** tokens and receive **lCSPR** (Liquid Staking Token) in return. 

Unlike traditional staking where assets are locked, **lCSPR** is a liquid ERC20 token that represents your stake plus accrued rewards. The exchange rate between CSPR and lCSPR increases over time as staking rewards accumulate, allowing users to unstake more CSPR than they deposited.

## Features
- **🪙 Liquid Staking**: Stake CSPR and mint lCSPR instantly.
- **📈 Auto-Compounding Rewards**: The value of lCSPR appreciates against CSPR.
- **🔓 Flexible Unstaking**: Unstake lCSPR to burn tokens and initiate a withdrawal request.
- **⏳ Withdraw Mechanism**: Claim your unstaked CSPR after the cooldown period (simulated for dev/testnet).
- **🔄 Real-Time UI**: data automatically refreshes after transactions.
- **🛡️ Secure Architecture**: Built with Rust (Odra Framework) and Casper best practices.

## Tech Stack
- **Frontend**: React, Vite, Casper JS SDK
- **Smart Contracts**: Rust, Odra Framework
- **Blockchain**: Casper Testnet (Condor/Delta)
- **Wallet**: Casper Wallet

## Prerequisites
- [Node.js](https://nodejs.org/) (v16+)
- [Casper Wallet Chrome Extension](https://www.casperwallet.io/)
- [Rust](https://www.rust-lang.org/) (If building contracts from source)

## Installation & Setup

### 1. Clone the Repository
```bash
git clone https://github.com/yourusername/casper-liquid-staking.git
cd casper-liquid-staking
```

### 2. Frontend Setup
Navigate to the frontend directory:
```bash
cd frontend
```

Install dependencies:
```bash
npm install
```

Start the development server:
```bash
npm run dev
```
The application will be available at `http://localhost:5173`.

### 3. Smart Contract (Optional)
If you want to deploy your own version of the contract:
```bash
cd liquid_staking
cargo odra build -b casper -t testnet
# Deploy using odra cargo command or casper-client
```

## How to Use

1.  **Connect Wallet**: Click the "Connect Wallet" button in the top right. Approve the connection in your Casper Wallet.
2.  **Stake**:
    *   Enter the amount of **CSPR** you want to stake.
    *   Click **Stake**.
    *   Sign the transaction in your wallet.
    *   Wait for the transaction to confirm. Your **lCSPR Balance** will update.
3.  **Unstake**:
    *   Switch to the "Unstake" tab or section (if applicable) or use the Unstake card.
    *   Enter the amount of **lCSPR** to burn.
    *   Click **Unstake**.
    *   Sign the transaction.
    *   This initiates the cooldown period.
4.  **Withdraw**:
    *   Once the unstake transaction is confirmed, the "Withdraw" card will show your pending amount.
    *   Wait for the unlock time (if displayed/applicable).
    *   Click **Withdraw** to claim your original CSPR + rewards.

## Project Structure
```
├── frontend/          # React Application
│   ├── src/           # Components (LiquidStaking.jsx, Connect.jsx)
│   └── public/        # Static assets
└── liquid_staking/    # Rust Smart Contracts (Odra)
    ├── src/           # Contract logic
    └── tests/         # Unit tests
```

## Hackathon Context
Detailed specifically for the **Casper Hackathon 2026**.
- **Track**: Liquid Staking / DeFi
- **Goal**: Demonstrate a functional, user-friendly liquid staking solution on Casper.

## License
MIT
