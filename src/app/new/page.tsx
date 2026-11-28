import type { Metadata } from "next";
import { SubmitForm } from "@/components/submit/submit-form";

export const metadata: Metadata = { title: "Проверить код" };

export default function NewReviewPage() {
  return (
    <div className="mx-auto max-w-[1240px] px-5 pb-8 pt-10 sm:px-8 sm:pt-14">
      <h1 className="font-display text-[clamp(2rem,4.2vw,3.25rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-ink">
        Проверить код
      </h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-graphite">
        Вставьте фрагмент, загрузите архив проекта или дайте ссылку на GitHub. Через минуту получите оценку и
        замечания, привязанные к строкам.
      </p>
      <div className="mt-10">
        <SubmitForm />
      </div>
    </div>
  );
}
