import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { X509Certificate } from "node:crypto";
import { resolve } from "node:path";

/** Leaf certificate only. This never installs a CA or changes the OS trust store. */
export function localCertificate() {
  const directory=resolve("certificates"); const cert=resolve(directory,"localhost.pem"); const key=resolve(directory,"localhost-key.pem");
  const bundled="C:/Program Files/Git/usr/bin/openssl.exe";
  const openssl=process.env.LIFEHINT_OPENSSL_PATH ?? (existsSync(bundled)?bundled:"openssl");
  if(existsSync(cert)&&existsSync(key)) {
    try {
      const leaf=new X509Certificate(readFileSync(cert));
      if(leaf.ca||!leaf.checkIssued(leaf)||!leaf.verify(leaf.publicKey)||!leaf.checkHost("localhost"))throw new Error("Invalid project leaf certificate");
      execFileSync(openssl,["x509","-in",cert,"-checkend","86400","-noout"],{stdio:"ignore",windowsHide:true}); return {cert,key};
    } catch { /* renew an invalid or expiring project leaf */ }
  }
  mkdirSync(directory,{recursive:true});
  const config=resolve(directory,"openssl.cnf");
  // Do not inherit Git/OpenSSL's v3_ca extension, which duplicates CA constraints.
  writeFileSync(config,"[req]\ndistinguished_name=dn\n[dn]\nCN=localhost\n");
  try {
    execFileSync(openssl,["req","-x509","-config",config,"-newkey","rsa:2048","-sha256","-nodes","-days","30","-subj","/CN=localhost","-addext","subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1","-addext","basicConstraints=critical,CA:FALSE","-addext","extendedKeyUsage=serverAuth","-keyout",key,"-out",cert],{stdio:"ignore",windowsHide:true,timeout:30000});
  } catch { throw new Error("Could not create LifeHint's local TLS certificate. Install OpenSSL or set LIFEHINT_OPENSSL_PATH to a trusted local executable."); }
  return {cert,key};
}
