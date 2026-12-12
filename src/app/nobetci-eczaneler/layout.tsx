import { ToolNavigation } from "@/components/tool-navigation";
import { PharmacyFinder } from "./pharmacy-finder";
import "maplibre-gl/dist/maplibre-gl.css";
import "./pharmacies.css";

export default function PharmacyLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="pharmacy-page" lang="tr">
      <a className="skip-link" href="#pharmacy-main">İçeriğe geç</a>
      <ToolNavigation language="tr" />
      <main id="pharmacy-main" tabIndex={-1}><PharmacyFinder>{children}</PharmacyFinder></main>
    </div>
  );
}
