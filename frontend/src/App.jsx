
import { useState } from 'react';
import './App.css';
import Connect from "./Connect";
import LiquidStaking from "./LiquidStaking";

function App() {
  const [publicKey, setPublicKey] = useState(null);

  return (
    <div className="App">
      <header className="App-header">
        <h1>Liquid Staking Wrapper</h1>
        <Connect setPublicKey={setPublicKey} publicKey={publicKey} />
      </header>

      <main>
        {!publicKey ? (
          <div className="card">
            <p>Please connect your Casper Wallet to interact with the protocol.</p>
          </div>
        ) : (
          <LiquidStaking publicKey={publicKey} />
        )}
      </main>
    </div>
  );
}

export default App;
