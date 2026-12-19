export function downloadFile(content: string, filename: string, mime: string) {
  downloadBlob(
    new Blob([content], { type: `${mime};charset=utf-8;` }),
    filename,
  );
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
