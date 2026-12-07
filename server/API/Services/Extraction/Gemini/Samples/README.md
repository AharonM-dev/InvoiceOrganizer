# Recorded Gemini responses (fictitious)

`generate-content-response.json` is a `models/{model}:generateContent` response body in the shape
the Gemini REST API returns, with a fictitious invoice (made-up supplier, tax id `123456782`,
amounts and items). It is not from a real document or a real API call.

Expected result of `GeminiResponseParser.Parse(...)` on it:

- `InvoiceNumber` = `INV-2026-00417`, `InvoiceDate` = 2026-11-24, `SupplierTaxId` = `123456782` (valid check digit), `Currency` = `ILS`
- 3 items. The 0.75 kg line becomes `Quantity = 1`, `UnitPrice = 48.00` (the line amount), with one parser warning
- `Subtotal` 157.70, `VatAmount` 28.39, `Total` 186.09. Lines, subtotal and total are consistent, so
  `ExtractedDataValidator` adds no further warnings (for a "today" between 2026-11-24 and 2033-11-24)
