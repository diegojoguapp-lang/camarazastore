"""Offline cross-check: official local schemas, digest, and XML signature. No trust-chain assertion."""
from pathlib import Path
from sys import argv
from base64 import b64decode
from hashlib import sha256
from lxml import etree
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric.padding import PKCS1v15

schema_dir = Path(argv[1]).resolve()

class LocalOnly(etree.Resolver):
    def resolve(self, url, public_id, context):
        path = (schema_dir / Path(url).name).resolve()
        if path.parent != schema_dir or path.suffix != ".xsd":
            raise ValueError("Unexpected schema")
        return self.resolve_filename(str(path), context)

parser = etree.XMLParser(no_network=True, resolve_entities=False, load_dtd=False)
parser.resolvers.add(LocalOnly())
schema = etree.XMLSchema(etree.parse(str(schema_dir / "siRecepDE_v150.xsd"), parser))
ns = {"s": "http://ekuatia.set.gov.py/sifen/xsd", "ds": "http://www.w3.org/2000/09/xmldsig#"}

def check(xml):
    root = etree.fromstring(xml, parser)
    schema.assertValid(root)
    de = root.find("s:DE", ns)
    sig = root.find("ds:Signature", ns)
    info = sig.find("ds:SignedInfo", ns)
    ref = info.find("ds:Reference", ns)
    if ref.get("URI") != "#" + de.get("Id"):
        raise ValueError("Invalid reference")
    if sha256(etree.tostring(de, method="c14n", exclusive=True)).digest() != b64decode(ref.findtext("ds:DigestValue", namespaces=ns)):
        raise ValueError("Invalid digest")
    cert = x509.load_der_x509_certificate(b64decode(sig.findtext(".//ds:X509Certificate", namespaces=ns)))
    cert.public_key().verify(b64decode(sig.findtext("ds:SignatureValue", namespaces=ns)),
                             # Materialize in-scope namespaces at the root of the inclusive subset.
                             etree.tostring(etree.fromstring(etree.tostring(info), parser), method="c14n"),
                             PKCS1v15(), hashes.SHA256())

if __name__ == "__main__":
    if len(argv) == 2:
        import sys
        check(sys.stdin.buffer.read())
    for name in argv[2:]:
        check(Path(name).read_bytes())
    print("OK: XSD y firma local")
