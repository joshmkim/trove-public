import { redirect } from "next/navigation";

/** Legacy route — inventory lives at /inventory. */
export default function HarucakeInventoryRedirect() {
  redirect("/inventory");
}
