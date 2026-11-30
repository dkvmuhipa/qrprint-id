import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { PdfToolsClient } from "@/components/PdfToolsClient";

export const metadata: Metadata = {
  title:
    "Alat PDF & Scan Dokumen Gratis — CamScanner, Gabung, Pisah PDF | Ngeprint",
  description:
    "Scan dokumen dari kamera HP dengan pelurus perspektif & filter hapus bayangan ala CamScanner, gabung banyak PDF, ekstrak halaman, atau foto ke PDF A4 100% gratis di browser.",
};

export default function PdfToolsPage() {
  return (
    <div className="bg-ambient min-h-screen">
      <Navbar />
      <PdfToolsClient />
    </div>
  );
}
