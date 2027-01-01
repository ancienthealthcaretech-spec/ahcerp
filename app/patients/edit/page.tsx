"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PatientEditor } from "@/components/PatientEditor";
import { Head, Loaded } from "@/components/ui";
import { db, must, type Patient } from "@/lib/db";
import { useLoad } from "@/lib/hooks";

export default function EditPatientPage() {
  const router = useRouter();
  const id = useSearchParams().get("id") ?? "";
  const patient = useLoad<Patient>(() => must(db.from("patients").select("*").eq("id", id).single()), id);

  return (
    <Loaded from={patient}>
      {(p) => (
        <>
          <nav className="crumb" aria-label="Breadcrumb">
            <Link href="/patients/">Patients</Link> / <Link href={`/patients/view/?id=${p.id}`}>{p.name}</Link> / <span>Edit</span>
          </nav>
          <Head title={`Edit ${p.name}`} />
          <PatientEditor
            patient={p}
            cancelHref={`/patients/view/?id=${p.id}`}
            onSaved={() => router.replace(`/patients/view/?id=${p.id}`)}
          />
        </>
      )}
    </Loaded>
  );
}
