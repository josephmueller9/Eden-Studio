/** File helpers: download blobs and read user-picked files. */

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function downloadText(text: string, fileName: string, mime = 'application/json'): void {
  downloadBlob(new Blob([text], { type: mime }), fileName);
}

export function safeFileName(name: string): string {
  return name.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'project';
}

export function readFileBytes(file: Blob): Promise<ArrayBuffer> {
  return file.arrayBuffer();
}

export function readFileText(file: Blob): Promise<string> {
  return file.text();
}
