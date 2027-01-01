"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PatientEditor } from "@/components/PatientEditor";
import { Head } from "@/components/ui";

export default function NewPatientPage() {
  const router = useRouter();
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const next = params.get("next");

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/patients/">Patients</Link> / <span>New patient</span>
      </nav>
      <Head title="Register new patient" />
      <PatientEditor
        initialName={name}
        cancelHref={next || "/patients/"}
        onSaved={(p) => {
          if (next) {
            const sep = next.includes("?") ? "&" : "?";
            router.replace(`${next}${sep}patient=${p.id}`);
          } else {
            router.replace(`/patients/view/?id=${p.id}`);
          }
        }}
      />
    </>
  );
}
