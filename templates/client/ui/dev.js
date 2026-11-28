// Development switch, off in the template. `scripts\tauri-check.ps1 -InsecureDev` turns it on in the working copy ONLY, together with the
// `dangerous-settings` feature of the HTTP plugin: the client then accepts the self-signed certificate of a local test server.
// Never ship a build with this on: it switches off the check that the server is the one it claims to be.
globalThis.__DAS_INSECURE_DEV__ = false;
