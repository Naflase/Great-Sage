// Test-only certificates: a throwaway CA and a leaf it signs, made with the system
// openssl in a temp directory, so no private key is ever committed.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const OPENSSL = "/usr/bin/openssl";

export interface TestCerts { ca: string; cert: string; key: string }

function openssl(dir: string, args: string[]): void {
  execFileSync(OPENSSL, args, { cwd: dir, stdio: "ignore" });
}

export function makeTestCerts(dir: string, opts: { san?: string } = {}): TestCerts {
  const san = opts.san ?? "IP:127.0.0.1";
  openssl(dir, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", `/CN=Sage Test CA ${basename(dir)}`,
    "-keyout", "ca.key", "-out", "ca.pem"]);
  openssl(dir, ["req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=Sage Test Leaf", "-keyout", "leaf.key", "-out", "leaf.csr"]);
  writeFileSync(join(dir, "leaf.ext"), `subjectAltName=${san}\nbasicConstraints=CA:FALSE\n`);
  openssl(dir, ["x509", "-req", "-in", "leaf.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "2",
    "-extfile", "leaf.ext", "-out", "leaf.pem"]);
  return {
    ca: readFileSync(join(dir, "ca.pem"), "utf8"),
    cert: readFileSync(join(dir, "leaf.pem"), "utf8"),
    key: readFileSync(join(dir, "leaf.key"), "utf8"),
  };
}
