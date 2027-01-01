"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Head, Loaded } from "@/components/ui";
import { db, type Item, must } from "@/lib/db";
import { money } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

export default function Fees() {
  const params = useSearchParams();
  const [kind, setKind] = useState<Item["kind"]>(params.get("kind") === "medicine" ? "medicine" : "service");
  const [text, setText] = useState("");
  const items = useLoad<Item[]>(() => must(db.from("items").select("*").order("category").order("name")));

  return (
    <>
      <Head title="Fees &amp; catalogue">
        <Link className="btn" href={`/fees/new/?kind=${kind}`}>New {kind}</Link>
      </Head>
      <div className="tabs">
        <button type="button" aria-pressed={kind === "service"} onClick={() => setKind("service")}>Services &amp; therapies</button>
        <button type="button" aria-pressed={kind === "medicine"} onClick={() => setKind("medicine")}>Medicines</button>
      </div>
      <div className="toolbar">
        <input className="search" type="search" aria-label="Search" placeholder={`Search ${kind}s`} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <Loaded from={items}>
        {(all) => {
          const list = all.filter((i) => i.kind === kind && i.name.toLowerCase().includes(text.trim().toLowerCase()));
          const groups = [...new Set(list.map((i) => i.category))];
          const unset = all.filter((i) => i.kind === kind && i.active && i.price === null).length;
          return (
            <>
              {unset > 0 && <p className="soft">{unset} {unset === 1 ? `${kind} has` : `${kind}s have`} no {kind === "service" ? "fee" : "price"} yet. Click Edit to set it.</p>}
              {!list.length && <p className="empty">{text ? "Nothing matches." : "No medicines yet. Add the ones you sell or use."}</p>}
              {groups.map((g) => (
                <section key={g} className="card">
                  <h2>{g || "Other"}</h2>
                  <ul className="rows">
                    {list.filter((i) => i.category === g).map((i) => (
                      <li key={i.id} className={i.active ? undefined : "off"}>
                        <Link className="fill" href={`/fees/edit/?id=${i.id}`}>
                          <span>
                            <b>{i.name}</b>
                            <small>{[i.minutes && `${i.minutes} minutes`, i.unit, !i.active && "not in use"].filter(Boolean).join(" · ")}</small>
                          </span>
                          <span className="sum">{i.price === null ? <small className="red">Not set</small> : <b>{money(i.price)}</b>}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </>
          );
        }}
      </Loaded>
    </>
  );
}
