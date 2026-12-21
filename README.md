# Inventory Tools

Two single-file browser tools for monthly stockroom counting, ServiceNow CMDB reconciliation and IT asset disposal. No backend, no build step: data lives in the browser (localStorage) and moves between the two tools as CSV files.

| File | Runs on | Purpose |
|---|---|---|
| `scanner.html` | iPhone / iPad (must be served over HTTPS for camera access) | Count boxes by scanning device labels; disposal boxes capture the full label (serial, asset tag, part number, warranty). Exports one CSV per box. |
| `inventory-manager.html` | Desktop Chrome or Edge (works from `file://`) | Monthly counts, box registry and QR labels, reconciliation against ServiceNow exports, Disposal report, restock, headcount flow, cost center chargeback, backup. |

## Using the scanner on a phone

The scanner is published with GitHub Pages (HTTPS, required by iOS for the camera):

`https://fabioyagui.github.io/inventory-tools/`

Open it in Safari, allow the camera, then use Share > Add to Home Screen so it opens like an app. Counts are stored on the phone only; nothing is sent to GitHub.

The Manager is meant to be downloaded and opened locally in Chrome or Edge (its Data folder feature needs a desktop browser).

## Versions

- Inventory Manager **v1.28.2**
- Label Scanner **v1.3.2** and trial **v2.1.1**

Each file carries its own changelog in the comment at the top of the source.

## Typical flow

1. Print box and location QR labels from the Manager (Boxes tab).
2. On the phone, scan the box QR, count the devices, close the box and tap Export CSV. Each closed box shows the folder its file belongs in and whether it was already exported; a short guide names the folder before the share sheet opens.
3. In the Manager, connect the Data folder once (bar at the top of the page) and use Auto-load, or choose the CSV files by hand (several at once).
4. Load the ServiceNow `alm_hardware` export and run the reconciliation (Reconcile tab).

### Disposal

- On the scanner, tick **Disposal box** when starting a box. Pick the label brand on the camera (HP / Lenovo / Apple). Each device is saved as one record with serial, asset tag, part number and warranty. Serial and asset tag are both mandatory: the pair is what the Manager verifies against ServiceNow.
- Save the CSVs of disposal boxes in `Data/Disposal/YYYY-MM/` (the scanner names them `disposal-YYYY-MM-BOX.csv`).
- In the Manager, the **Disposal** tab is a 4-step guide: load the scanner files, add the ServiceNow data, review the flags, export. Reports are saved in `Data/Disposal/YYYY-MM/Reports/`. A printable handover sheet is optional.

## Data folder (optional, Chrome / Edge)

```
Data/
  PhysicalCount/YYYY-MM/   scanner CSVs of count boxes (inventory-YYYY-MM-BOX.csv)
  ServiceNow/YYYY-MM/      alm_hardware export
  Disposal/YYYY-MM/        scanner CSVs of disposal boxes (disposal-YYYY-MM-BOX.csv) + "Pending disposal" export from ServiceNow
  Disposal/YYYY-MM/Reports/  disposal reports written by the Manager
  Tasks/YYYY-MM/           weekly task exports (cost center)
  Hardware/YYYY-MM/        stockroom snapshot (cost center)
  Value/values.xlsx        price list per model (cost center)
```

The Manager shows one Data folder bar at the top of every tab: connection state, what the browser will ask, and a folder map with what goes where. Select the folder named `Data` itself, not one of its subfolders. "Create missing folders" builds the month folders after the one-time permission to save.

When the Manager is opened from disk (downloaded file), `Data` lives next to the HTML file. The bar shows the folder the file was opened from and copies that path when "Connect folder" is clicked; paste it in the address bar of the browser's folder window and select that folder. The Manager checks it (folder name and the HTML file inside it), uses `Data` inside it and creates `Data` and the month folders when they do not exist. Browsers do not let a page turn a path into access, so the folder has to be selected once. A folder remembered from another copy of the file is flagged as not confirmed instead of being used silently.

## Scanner v2 (trial)

`scanner-v2.html` is the new interface for the Label Scanner, published next to the current one so it can be tried on real boxes before it replaces it. Open `https://fabioyagui.github.io/inventory-tools/scanner-v2.html`.

- Same label reading, same CSV, same folders, same data on the phone: both versions see the same boxes, so going back to `scanner.html` is always possible.
- Three screens: Home (what is pending), Scan (camera first, fields read shown on the picture, Undo last), Send (closed boxes and where each file goes).
- Camera and reading engine of the Tech Refresh stock check (v2.1.0): the whole picture is read in strips, so all the barcodes of a label are picked up together. A saved device shows a green screen with a check mark and its number; a device already in the box shows an orange warning.
- Count boxes record serial, asset tag and warranty end date of each device (the part number is kept when read). Disposal boxes keep the manufacturer rules.
- Works offline once opened: the reading engine (ZXing) is embedded in the file and `scanner-sw.js` keeps the page available without a network. Add it to the Home Screen to use it like an app.

## Notes

- Folder refreshes **combine continued scans** by default, including numbered copies. For full recounts, choose **Use latest complete count only** in Import scans and auto-load the month. This setting is saved per month and applies to every box in it. Keep the original CSVs.
- Manual imports use only the latest complete count per box. For partial counts use the folder in combined mode.
- Open one scanner tab at a time. If another tab changes a box, reload before scanning again.
- Run the regression tests with `node --test tests/inventory.test.js` (Node 22+).
- All data stays in the browser that created it. Export a JSON backup regularly (Backup tab).
- Label patterns for Lenovo and Apple are a first version; HP patterns are validated on real labels.
