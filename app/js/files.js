export async function saveFile(name, type, content) {
  // The Android app asks where to save the file.
  if (window.nativeApp)
    return new Promise((done) => {
      window.fileSaved = done;
      try {
        nativeApp.saveFile(name, type, content);
      } catch {
        done(false);
      }
    });

  const file = new File([content], name, { type });
  // Some phones have no useful download folder, so offer the share sheet there. It needs HTTPS.
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch {
      return false;
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return true;
}
