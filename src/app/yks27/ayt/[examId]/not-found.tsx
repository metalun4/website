import { WorkspaceEmpty } from "../../workspace-ui";

export default function AytExamNotFound() {
  return <main className="yks-page"><div>
    <h1 id="yks-content" tabIndex={-1} className="mb-6">AYT denemesi bulunamadı</h1>
    <WorkspaceEmpty title="Bu bağlantıya ait AYT denemesi yok" href="/yks27/ayt" action="AYT denemelerine dön">Kayıtlı denemelerinden birini aç.</WorkspaceEmpty>
  </div></main>;
}
