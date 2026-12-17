// A signed PUT needs no bearer headers. XHR exposes progress for larger videos.
export function uploadMedia(file, { pathname, presignedUrl, url }, onUploadProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const fail = () => reject(new Error('Не удалось загрузить файл. Проверьте соединение и попробуйте ещё раз.'));
    xhr.open('PUT', presignedUrl);
    xhr.timeout = 10 * 60000;
    xhr.responseType = 'json';
    // Match @vercel/blob 2.9's PUT response format, including the saved pathname.
    xhr.setRequestHeader('x-api-version', '13');
    xhr.setRequestHeader('Content-Type', file.type);
    xhr.setRequestHeader('x-content-type', file.type);
    xhr.setRequestHeader('x-vercel-blob-access', 'private');
    xhr.upload.onprogress = ({ loaded, total }) => {
      if (total) onUploadProgress?.({ percentage: loaded * 100 / total });
    };
    xhr.onerror = xhr.onabort = xhr.ontimeout = fail;
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300 || xhr.response?.pathname !== pathname) return fail();
      resolve({ url });
    };
    xhr.send(file);
  });
}
