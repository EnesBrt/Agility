// Tauri 2.13.1 stamps the first bundle-type placeholder during packaging,
// then restores the original executable in target/release. Reproduce that
// single change in memory and require every installed byte to match.
// https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.13.1/crates/tauri-bundler/src/bundle.rs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const [format, original, packaged] = process.argv.slice(2);
assert(
  (format === "nsis" || format === "deb") && original && packaged,
  "Expected a package format (nsis or deb), build path and installed path",
);

const expected = readFileSync(original);
if (format === "nsis") {
  // The NSIS launcher can be 32-bit. Verify the app that it installs.
  // https://learn.microsoft.com/en-us/windows/win32/debug/pe-format
  const pe = expected.readUInt32LE(0x3c);
  assert.equal(expected.toString("ascii", pe, pe + 4), "PE\0\0", "Expected a Windows executable");
  assert.equal(expected.readUInt16LE(pe + 4), 0x8664, "Expected the x64 Agility executable");
}
const marker = "__TAURI_BUNDLE_TYPE_VAR_UNK";
const offset = expected.indexOf(marker);
assert(offset !== -1, "Could not find the Tauri package marker in the original build");
expected.write(format === "nsis" ? "NSS" : "DEB", offset + marker.length - 3, "ascii");
assert(expected.equals(readFileSync(packaged)), "Package contents differ from the expected Tauri build");
console.log("Verified packaged executable for " + format + " (" + expected.length + " bytes)");
