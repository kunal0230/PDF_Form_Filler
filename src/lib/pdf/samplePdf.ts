import { PDFDocument, rgb, StandardFonts } from "pdf-lib";

export async function generateSampleInteractiveForm(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const form = pdfDoc.getForm();

  // Page 1: Personal & Tax Information
  const page1 = pdfDoc.addPage([612, 792]);
  const navy = rgb(0.08, 0.14, 0.28);
  const muted = rgb(0.35, 0.4, 0.48);
  const lineGray = rgb(0.82, 0.85, 0.9);
  const fillBg = rgb(0.97, 0.98, 1);

  page1.drawRectangle({
    x: 0,
    y: 720,
    width: 612,
    height: 72,
    color: navy,
  });
  page1.drawText("FORM W-9X — CONTRACTOR & VERIFICATION APPLICATION", {
    x: 42,
    y: 752,
    size: 14,
    font: helveticaBold,
    color: rgb(1, 1, 1),
  });
  page1.drawText("Sample Interactive AcroForm PDF  •  2 Pages  •  All fields local & private", {
    x: 42,
    y: 734,
    size: 9.5,
    font: helvetica,
    color: rgb(0.78, 0.84, 0.95),
  });

  const drawLabel = (
    page: typeof page1,
    text: string,
    x: number,
    y: number,
    required = false
  ) => {
    page.drawText(required ? `${text} *` : text, {
      x,
      y,
      size: 9.5,
      font: helveticaBold,
      color: navy,
    });
  };

  // Full Name (Required)
  drawLabel(page1, "1. Full Legal Name", 42, 686, true);
  const fullName = form.createTextField("Full_Legal_Name");
  fullName.enableRequired();
  fullName.addToPage(page1, {
    x: 42,
    y: 656,
    width: 340,
    height: 24,
    borderWidth: 1,
    borderColor: lineGray,
    backgroundColor: fillBg,
  });

  // Tax ID / SSN (Max 11 chars)
  drawLabel(page1, "2. Reference / Tax ID (Max 11)", 400, 686, true);
  const taxId = form.createTextField("Tax_ID_Number");
  taxId.enableRequired();
  taxId.setMaxLength(11);
  taxId.addToPage(page1, {
    x: 400,
    y: 656,
    width: 170,
    height: 24,
    borderWidth: 1,
    borderColor: lineGray,
    backgroundColor: fillBg,
  });

  // Email
  drawLabel(page1, "3. Email Address", 42, 628, true);
  const email = form.createTextField("Email_Address");
  email.enableRequired();
  email.addToPage(page1, {
    x: 42,
    y: 598,
    width: 260,
    height: 24,
    borderWidth: 1,
    borderColor: lineGray,
    backgroundColor: fillBg,
  });

  // Country Dropdown
  drawLabel(page1, "4. Country of Residence", 320, 628);
  const country = form.createDropdown("Country");
  country.addOptions([
    "United States",
    "Canada",
    "United Kingdom",
    "India",
    "Germany",
    "Australia",
    "Other",
  ]);
  country.select("United States");
  country.addToPage(page1, {
    x: 320,
    y: 598,
    width: 250,
    height: 24,
    borderWidth: 1,
    borderColor: lineGray,
    backgroundColor: fillBg,
  });

  // Street Address
  drawLabel(page1, "5. Street Address", 42, 570);
  const address = form.createTextField("Street_Address");
  address.addToPage(page1, {
    x: 42,
    y: 540,
    width: 528,
    height: 24,
    borderWidth: 1,
    borderColor: lineGray,
    backgroundColor: fillBg,
  });

  // Entity Type Radio Group
  drawLabel(page1, "6. Federal Tax Classification (Select One)", 42, 508, true);
  const entityType = form.createRadioGroup("Tax_Classification");
  entityType.enableRequired();
  const radioLabels = [
    { label: "Individual / Sole Proprietor", value: "Individual", x: 42, y: 482 },
    { label: "C Corporation", value: "C_Corp", x: 240, y: 482 },
    { label: "S Corporation", value: "S_Corp", x: 380, y: 482 },
    { label: "LLC / Partnership", value: "LLC", x: 42, y: 456 },
    { label: "Nonprofit / Exempt", value: "Nonprofit", x: 240, y: 456 },
  ];
  for (const r of radioLabels) {
    entityType.addOptionToPage(r.value, page1, {
      x: r.x,
      y: r.y,
      width: 14,
      height: 14,
      borderWidth: 1,
      borderColor: navy,
    });
    page1.drawText(r.label, {
      x: r.x + 22,
      y: r.y + 3,
      size: 10,
      font: helvetica,
      color: navy,
    });
  }

  // Checkboxes
  drawLabel(page1, "7. Certifications & Preferences", 42, 420);
  const certUs = form.createCheckBox("Certify_US_Person");
  certUs.addToPage(page1, {
    x: 42,
    y: 394,
    width: 15,
    height: 15,
    borderWidth: 1,
    borderColor: navy,
  });
  page1.drawText("I certify that all information provided is accurate and complete.", {
    x: 66,
    y: 397,
    size: 10,
    font: helvetica,
    color: navy,
  });

  const electronicDelivery = form.createCheckBox("Consent_Electronic_Delivery");
  electronicDelivery.check();
  electronicDelivery.addToPage(page1, {
    x: 42,
    y: 368,
    width: 15,
    height: 15,
    borderWidth: 1,
    borderColor: navy,
  });
  page1.drawText("I consent to receive electronic statements and confirmations.", {
    x: 66,
    y: 371,
    size: 10,
    font: helvetica,
    color: navy,
  });

  // Multiline Notes
  drawLabel(page1, "8. Additional Notes / Special Instructions", 42, 330);
  const notes = form.createTextField("Additional_Notes");
  notes.enableMultiline();
  notes.addToPage(page1, {
    x: 42,
    y: 210,
    width: 528,
    height: 112,
    borderWidth: 1,
    borderColor: lineGray,
    backgroundColor: fillBg,
  });

  page1.drawText("Page 1 of 2  •  Continue to Page 2 for Declaration & Signature", {
    x: 42,
    y: 42,
    size: 9,
    font: helvetica,
    color: muted,
  });

  // Page 2: Declaration & Signature Box
  const page2 = pdfDoc.addPage([612, 792]);
  page2.drawText("DECLARATION & AUTHORIZED SIGNATURE", {
    x: 42,
    y: 734,
    size: 14,
    font: helveticaBold,
    color: navy,
  });
  page2.drawLine({
    start: { x: 42, y: 722 },
    end: { x: 570, y: 722 },
    thickness: 1.5,
    color: navy,
  });

  page2.drawText(
    "Under penalties of perjury, I declare that the information entered on this form is true, correct, and complete.",
    {
      x: 42,
      y: 692,
      size: 10,
      font: helvetica,
      color: muted,
    }
  );

  drawLabel(page2, "Printed Signatory Name", 42, 646, true);
  const sigName = form.createTextField("Signatory_Printed_Name");
  sigName.enableRequired();
  sigName.addToPage(page2, {
    x: 42,
    y: 616,
    width: 310,
    height: 24,
    borderWidth: 1,
    borderColor: lineGray,
    backgroundColor: fillBg,
  });

  drawLabel(page2, "Date (YYYY-MM-DD)", 372, 646);
  const sigDate = form.createTextField("Signature_Date");
  sigDate.addToPage(page2, {
    x: 372,
    y: 616,
    width: 198,
    height: 24,
    borderWidth: 1,
    borderColor: lineGray,
    backgroundColor: fillBg,
  });

  page2.drawText("Signature Box (Use the Signature tool in the toolbar to draw, type, or upload)", {
    x: 42,
    y: 580,
    size: 9.5,
    font: helveticaBold,
    color: navy,
  });
  page2.drawRectangle({
    x: 42,
    y: 470,
    width: 340,
    height: 98,
    borderWidth: 1.2,
    borderColor: lineGray,
    color: fillBg,
  });
  page2.drawText("Sign inside this box", {
    x: 162,
    y: 514,
    size: 9.5,
    font: helvetica,
    color: muted,
  });

  page2.drawText("Page 2 of 2  •  Sample Interactive Form", {
    x: 42,
    y: 42,
    size: 9,
    font: helvetica,
    color: muted,
  });

  const saved = await pdfDoc.save();
  return new Uint8Array(saved);
}
