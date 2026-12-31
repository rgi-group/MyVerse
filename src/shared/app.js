// The phone and tablet app shows these pages inside itself and listens here. In a browser there
// is no app, so nothing is told.
export const inApp = () => !!globalThis.ReactNativeWebView
export const tellApp = (msg) => { try { globalThis.ReactNativeWebView?.postMessage(JSON.stringify(msg)) } catch { /* no app */ } }
