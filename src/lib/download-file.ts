export function downloadFile(blob: Blob, filename: string, onDownload?: (file: File) => void) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  onDownload?.(new File([blob], filename, { type: blob.type }));
}
