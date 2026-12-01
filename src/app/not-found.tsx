import Link from "next/link";
import { MessageCard, messageButtonClass } from "@/components/ui/MessageCard";

export const metadata = { title: "Not found | OddFramed" };

export default function NotFound() {
  return (
    <MessageCard
      title="Not found"
      actions={
        <>
          <Link href="/" className={messageButtonClass}>Map</Link>
          <Link href="/collections" className={messageButtonClass}>Collections</Link>
        </>
      }
    >
      This page or collection doesn&apos;t exist, or it belongs to another account.
    </MessageCard>
  );
}
