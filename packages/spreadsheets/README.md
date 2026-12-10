# @das-forge/spreadsheets

Spreadsheets for DAS-Forge. Moved out of the core (0.1.520): not every application works with tables, and the module is developed on its own. Own code, no spreadsheet library (SheetJS has open vulnerabilities, exceljs is heavy); the archive and XML layer is shared with the core's `documents` module (`@das-forge/core/office`), the archive libraries `yauzl` and `yazl` come with the core.

```js
import * as xlsx from '@das-forge/spreadsheets';
const bytes = await xlsx.buildWorkbook({ title: 'Orders', sheets: [{ name: 'Orders', columns: [...], rows: [...] }] });
const book = await xlsx.readSpreadsheet(bytes);      // .xlsx .xlsm .xlsb .ods .xls, strict: limits, no macros, no external links
```

Full description (formats, limits, safety, row mapping, isolated reading): `docs/guide/02-modules.md`, section "xlsx". Everything that was `xlsx.*` in the core is the same here; only the import changed (it used to be `import { xlsx } from '@das-forge/core'`).
