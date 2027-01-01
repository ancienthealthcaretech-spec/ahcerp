"use client";
import Link from "next/link";
import { useState } from "react";
import { Head, Loaded } from "@/components/ui";
import { db, must, type Patient } from "@/lib/db";
import { today } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

export default function Patients() {
  const [text, setText] = useState("");
  const [limit, setLimit] = useState(50);
  const patients = useLoad<Patient[]>(() => {
    const q = db.from("patients").select("*").order("created_at", { ascending: false }).limit(limit);
    return must(text.trim() ? q.ilike("search", `%${text.trim()}%`) : q);
  }, `${text}|${limit}`);

  const year = Number(today().slice(0, 4));

  return (
    <>
      <Head title="Patients">
        <Link className="btn" href="/patients/new/">New patient</Link>
      </Head>
      <div className="toolbar">
        <input
          className="search"
          type="search"
          aria-label="Search patients"
          placeholder="Search by name, phone or OP number"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <Loaded from={patients}>
        {(list) =>
          list.length ? (
            <>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>OP No</th>
                      <th>Patient</th>
                      <th>Phone</th>
                      <th>Place</th>
                      <th>Prakruthi</th>
                      <th>Alerts</th>
                      <th className="num">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((p) => (
                      <tr key={p.id}>
                        <td><small>{p.op_number || "—"}</small></td>
                        <td>
                          <Link className="row-link" href={`/patients/view/?id=${p.id}`}>{p.name}</Link>
                          {p.birth_year && <small style={{ display: "block" }}>{year - p.birth_year} yrs</small>}
                        </td>
                        <td>{p.phone || "—"}</td>
                        <td>{p.place || "—"}</td>
                        <td>{p.prakruthi ? <span className="badge green">{p.prakruthi}</span> : <small>—</small>}</td>
                        <td>{p.allergies ? <span className="badge red">Allergy</span> : <small>—</small>}</td>
                        <td className="num">
                          <div className="actions" style={{ justifyContent: "flex-end" }}>
                            <Link className="quiet" href={`/patients/edit/?id=${p.id}`}>Edit</Link>
                            <Link className="btn line small" href={`/patients/view/?id=${p.id}`}>Case sheet</Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {list.length === limit && (
                <div><button className="btn line" onClick={() => setLimit(limit + 50)}>Show more</button></div>
              )}
            </>
          ) : (
            <p className="empty">{text ? "No patient matches your search." : "No patients registered yet."}</p>
          )
        }
      </Loaded>
    </>
  );
}
