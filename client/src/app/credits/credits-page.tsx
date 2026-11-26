import noticeMarkdown from "virtual:barz-data-notice";
import { PageTitle } from "@/shared/a11y/page-title";
import { PublicFrame } from "../routes/public-frame";
import { NoticeDocument } from "./notice-document";
import { parseNoticeMarkdown } from "./notice-markdown";

const notice = parseNoticeMarkdown(noticeMarkdown);

export function CreditsPage() {
  return (
    <PublicFrame>
      <PageTitle parts={["Credits"]} />
      <div className="flex max-w-3xl flex-col gap-6">
        <h1 className="type-display">Credits</h1>
        <NoticeDocument blocks={notice} />
      </div>
    </PublicFrame>
  );
}
