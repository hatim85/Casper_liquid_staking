
// Timeout (in ms) for requests to the extension [DEFAULT: 30 min]
const REQUESTS_TIMEOUT_MS = 30 * 60 * 1000;

export const getProvider = () => {
    let providerConstructor = window.CasperWalletProvider;
    if (providerConstructor === undefined) {
        // Return null or undefined instead of alerting immediately, allowing UI to handle "Not Installed" state
        return undefined;
    }
    // The documentation says providerConstructor({ timeout... }), but verification showed provider might be the object itself in some versions.
    // However, the official doc says it's a constructor function.
    // Defensive programming:
    if (typeof providerConstructor === 'function') {
        return providerConstructor({ timeout: REQUESTS_TIMEOUT_MS });
    }
    return providerConstructor;
};
