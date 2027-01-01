"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ItemEditor } from "@/components/ItemEditor";
import { Head, Loaded } from "@/components/ui";
import { db, type Item, must } from "@/lib/db";
import { useLoad } from "@/lib/hooks";

export default function EditFeeItemPage() {
  const router = useRouter();
  const id = useSearchParams().get("id") ?? "";
  const data = useLoad(async () => {
    const [item, all] = await Promise.all([
      must(db.from("items").select("*").eq("id", id).single()) as Promise<Item>,
      must(db.from("items").select("kind, category")) as Promise<{ kind: string; category: string }[]>,
    ]);
    return { item, categories: [...new Set(all.filter((i) => i.kind === item.kind && i.category).map((i) => i.category))] };
  }, id);

  return (
    <Loaded from={data}>
      {({ item, categories }) => (
        <>
          <nav className="crumb" aria-label="Breadcrumb">
            <Link href={`/fees/?kind=${item.kind}`}>Fees &amp; catalogue</Link> / <span>{item.name}</span>
          </nav>
          <Head title={`Edit ${item.name}`} />
          <ItemEditor
            item={item}
            kind={item.kind}
            categories={categories}
            cancelHref={`/fees/?kind=${item.kind}`}
            onSaved={() => router.replace(`/fees/?kind=${item.kind}`)}
          />
        </>
      )}
    </Loaded>
  );
}
