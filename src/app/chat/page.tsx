import { ChatApp } from "@/components/chat/chat-app";
import { uuidParam } from "@/lib/validation";

export default async function ChatPage({ searchParams }: PageProps<"/chat">) {
  const { c } = await searchParams;
  const parsed = uuidParam.safeParse({ id: typeof c === "string" ? c : "" });
  return <ChatApp initialConversationId={parsed.success ? parsed.data.id : null} />;
}
