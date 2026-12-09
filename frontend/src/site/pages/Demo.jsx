import { useMeta } from "../lib/meta";
import { DemoApp } from "../components/demo/DemoApp";

/** /demo/:id, the live demo after the form (app/demo/[id]/page.tsx). Not indexed. */
export default function Demo() {
  useMeta({ title: "Live demo · SalesMars", path: "/demo", index: false });
  return <DemoApp />;
}
