import { API_BASE, getToken } from '../api.js';

// XHR upload so the composer can show real progress and cancel in-flight files.
export function uploadFileWithProgress(file, { channelId, onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof XMLHttpRequest === 'undefined') {
      reject(new Error('Uploads are not supported in this browser.'));
      return;
    }
    const xhr = new XMLHttpRequest();
    const form = new FormData();
    form.append('file', file);
    if (channelId) form.append('channelId', channelId);
    xhr.open('POST', `${API_BASE}/api/uploads`);
    const token = getToken();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable || !onProgress) return;
      onProgress(Math.max(0, Math.min(100, Math.round((e.loaded / e.total) * 100))));
    };
    xhr.onload = () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText || 'null');
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && data) {
        if (onProgress) onProgress(100);
        resolve(data);
      } else {
        const message =
          xhr.status === 413
            ? 'That file is over the 20 MB upload limit.'
            : (data && (data.error || data.message)) ||
              (xhr.status ? `Upload failed (${xhr.status})` : "Can't reach Parallax. Check your connection and try again.");
        const err = new Error(message);
        err.status = xhr.status;
        reject(err);
      }
    };
    xhr.onerror = () => reject(new Error("Can't reach Parallax. Check your connection and try again."));
    xhr.onabort = () => {
      const err = new Error('Upload cancelled');
      err.cancelled = true;
      reject(err);
    };
    const onAbort = () => xhr.abort();
    if (signal) {
      if (signal.aborted) {
        xhr.abort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    xhr.send(form);
  });
}

export function formatBytesShort(n) {
  const bytes = Number(n) || 0;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
