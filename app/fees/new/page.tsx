"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ItemEditor } from "@/components/ItemEditor";
import { Head, Loaded } from "@/components/ui";
import { db, type Item, must } from "@/lib/db";
import { useLoad } from "@/lib/hooks";

export default function NewFeeItemPage() {
  const router = useRouter();
  const kind = (useSearchParams().get("kind") === "medicine" ? "medicine" : "service") as Item["kind"];
  const items = useLoad<{ category: string }[]>(() => must(db.from("items").select("category").eq("kind", kind)));

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href={`/fees/?kind=${kind}`}>Fees &amp; catalogue</Link> / <span>New {kind}</span>
      </nav>
      <Head title={`Add ${kind}`} />
      <Loaded from={items}>
        {(all) => (
          <ItemEditor
            kind={kind}
            categories={[...new Set(all.map((i) => i.category).filter(Boolean))]}
            cancelHref={`/fees/?kind=${kind}`}
            onSaved={() => router.replace(`/fees/?kind=${kind}`)}
          />
        )}
      </Loaded>
    </>
  );
}
