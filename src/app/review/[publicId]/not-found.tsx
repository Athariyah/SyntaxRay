import type { Metadata } from "next";
import { ReviewMissing } from "@/components/review/review-missing";

export const metadata: Metadata = {
  title: "Ревью не найдено",
  robots: { index: false, follow: false },
};

export default function ReviewNotFound() {
  return <ReviewMissing />;
}
