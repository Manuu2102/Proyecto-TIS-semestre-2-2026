import { redirect } from "next/navigation";

// Los extras ahora se ven y se pagan dentro de Expensas (junto con la expensa y la mora)
export default function MisExtrasPage() {
  redirect("/mis-expensas");
}
