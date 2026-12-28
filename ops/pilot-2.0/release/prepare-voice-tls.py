#!/usr/bin/env python3
"""Provision a single private LAN address. The signing key exists only in process memory."""
import argparse
import ipaddress
import os
from pathlib import Path
import subprocess


def openssl(*args, data=None):
    return subprocess.run(["openssl", *args], input=data, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, check=True).stdout


def prepare(ip, folder):
    if not any(ip in ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")):
        raise SystemExit("Expected the server's home Wi-Fi IPv4 address")
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    authority = folder / "Aetherion-LAN.cer"
    ca = folder / "ca.pem"
    private = folder / "server.key"
    cert = folder / "server.pem"
    signer = openssl("req", "-x509", "-newkey", "rsa:3072", "-nodes", "-days", "91", "-sha256",
                     "-keyout", "/dev/stdout", "-out", ca, "-subj", "/CN=Aetherion LAN " + str(ip),
                     "-addext", "basicConstraints=critical,CA:TRUE,pathlen:0",
                     "-addext", "keyUsage=critical,keyCertSign,cRLSign")
    openssl("x509", "-in", ca, "-outform", "DER", "-out", authority)
    request = folder / "server.csr"
    openssl("req", "-new", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=" + str(ip),
            "-keyout", private, "-out", request)
    extensions = folder / "server.cnf"
    extensions.write_text("basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\n"
                          "extendedKeyUsage=serverAuth\nsubjectAltName=IP:" + str(ip) + "\n")
    openssl("x509", "-req", "-in", request, "-CA", ca, "-CAkey", "/dev/stdin",
            "-set_serial", "0x" + os.urandom(16).hex(), "-days", "90", "-sha256",
            "-extfile", extensions, "-out", cert, data=signer)
    openssl("verify", "-purpose", "sslserver", "-verify_ip", str(ip), "-CAfile", ca, cert)
    print("Public certificate:", authority)
    print(openssl("x509", "-in", ca, "-fingerprint", "-sha256", "-noout").decode().strip())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ip", type=ipaddress.IPv4Address)
    parser.add_argument("directory", type=Path)
    options = parser.parse_args()
    os.umask(0o077)
    prepare(options.ip, options.directory.resolve())
