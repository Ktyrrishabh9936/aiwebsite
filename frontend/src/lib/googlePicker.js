// Google Picker: the owner picks the one spreadsheet SalesMars may use (drive.file permission).
let loading = null;

function loadPickerLibrary() {
  if (window.google?.picker) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const done = () => window.gapi.load("picker", { callback: resolve, onerror: () => reject(new Error("Google Picker failed to load")) });
    if (window.gapi?.load) { done(); return; }
    const tag = document.createElement("script");
    tag.src = "https://apis.google.com/js/api.js";
    tag.async = true;
    tag.onload = done;
    tag.onerror = () => reject(new Error("Google Picker failed to load. Check your connection or ad blocker."));
    document.body.appendChild(tag);
  }).catch((error) => { loading = null; throw error; });
  return loading;
}

const DOC_TYPES = ["application/vnd.google-apps.document", "application/vnd.google-apps.spreadsheet", "application/vnd.google-apps.presentation",
  "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain", "text/csv", "text/markdown"].join(",");

function openPicker({ accessToken, apiKey, appId, title, view }) {
  const { picker } = window.google;
  return new Promise((resolve) => {
    new picker.PickerBuilder()
      .setTitle(title)
      .addView(view(picker))
      .setOAuthToken(accessToken)
      .setDeveloperKey(apiKey)
      .setAppId(appId)
      .setOrigin(window.location.protocol + "//" + window.location.host)
      .setCallback((data) => {
        if (data.action === picker.Action.PICKED) {
          const doc = data.docs?.[0];
          resolve(doc ? { id: doc.id, name: doc.name, mimeType: doc.mimeType } : null);
        } else if (data.action === picker.Action.CANCEL) {
          resolve(null);
        }
      })
      .build()
      .setVisible(true);
  });
}

/** Opens Google Picker for spreadsheets. Resolves {id, name} or null when the owner closes it. */
export async function pickSpreadsheet(keys) {
  await loadPickerLibrary();
  return openPicker({ ...keys, title: "Choose the sheet with your leads",
    view: (picker) => new picker.DocsView(picker.ViewId.SPREADSHEETS).setIncludeFolders(true).setSelectFolderEnabled(false).setMode(picker.DocsViewMode.LIST) });
}

/** Opens Google Picker for a document an agent should learn from (Docs, Sheets, Slides, PDF, Word, text). */
export async function pickDriveFile(keys) {
  await loadPickerLibrary();
  return openPicker({ ...keys, title: "Choose a document for your agent",
    view: (picker) => new picker.DocsView(picker.ViewId.DOCS).setMimeTypes(DOC_TYPES).setIncludeFolders(true).setSelectFolderEnabled(false).setMode(picker.DocsViewMode.LIST) });
}
