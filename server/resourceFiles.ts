export async function hasResourceFileHeader(file: Blob, extension: string) {
  const header = Buffer.from(await file.slice(0, 8).arrayBuffer())
  switch (extension) {
    case 'pdf': return header.subarray(0, 5).toString('ascii') === '%PDF-'
    case 'doc':
    case 'ppt':
    case 'xls': return header.equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))
    case 'docx':
    case 'pptx':
    case 'xlsx': return header.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))
    default: return false
  }
}
