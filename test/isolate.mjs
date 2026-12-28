// Loaded before every test file (see "scripts.test"): the tests never read the login of this machine
// (~/.technas/credentials.json). Each one that needs a login writes its own, in its own folder.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.TECHNAS_CONFIG_DIR = mkdtempSync(path.join(os.tmpdir(), "technas-no-login-"));
delete process.env.TECHNAS_SECRET;
delete process.env.TECHNAS_PAY_SECRET;
