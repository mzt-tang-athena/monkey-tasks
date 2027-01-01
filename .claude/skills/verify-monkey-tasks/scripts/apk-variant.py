"""Copy an APK with another version code, unsigned. The signature goes with
the change, so sign the copy before you install it.

usage: apk-variant.py <in.apk> <out.apk> <version code> [<abi to keep>]
"""
import struct
import sys
import zipfile

MANIFEST = "AndroidManifest.xml"
RESOURCE_MAP = 0x0180
START_ELEMENT = 0x0102
VERSION_CODE = 0x0101021B
TYPE_INT_DEC = 0x10
SIGNATURE_FILES = (".RSA", ".DSA", ".EC", ".SF")


def with_version_code(manifest, code):
    data = bytearray(manifest)
    resource_ids = ()
    at = struct.unpack_from("<H", data, 2)[0]
    while at < len(data):
        kind, header, size = struct.unpack_from("<HHI", data, at)
        if kind == RESOURCE_MAP:
            resource_ids = struct.unpack_from(f"<{(size - header) // 4}I", data, at + header)
        if kind == START_ELEMENT:
            start, width, count = struct.unpack_from("<HHH", data, at + header + 8)
            for n in range(count):
                attribute = at + header + start + n * width
                name = struct.unpack_from("<I", data, attribute + 4)[0]
                if name < len(resource_ids) and resource_ids[name] == VERSION_CODE:
                    if data[attribute + 15] != TYPE_INT_DEC:
                        sys.exit("apk-variant: the version code is not a plain number")
                    struct.pack_into("<I", data, attribute + 16, code)
                    return bytes(data)
            break
        at += size
    sys.exit("apk-variant: the manifest has no version code")


def main(source, target, code, abi=None):
    with zipfile.ZipFile(source) as src, zipfile.ZipFile(target, "w", allowZip64=True) as dst:
        for info in src.infolist():
            name = info.filename
            if name.startswith("META-INF/") and name.endswith((*SIGNATURE_FILES, "MANIFEST.MF")):
                continue
            if abi and name.startswith("lib/") and not name.startswith(f"lib/{abi}/"):
                continue
            body = src.read(name)
            if name == MANIFEST:
                body = with_version_code(body, int(code))
            dst.writestr(info, body, compress_type=info.compress_type)


if __name__ == "__main__":
    if len(sys.argv) not in (4, 5):
        sys.exit(__doc__)
    main(*sys.argv[1:])
