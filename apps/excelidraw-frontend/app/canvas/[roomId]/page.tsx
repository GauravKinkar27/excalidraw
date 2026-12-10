import { RoomCanvas } from "@/components/RoomCanvas";

// In Next.js 15 `params` is a Promise.
export default async function CanvasPage({
    params,
}: {
    params: Promise<{ roomId: string }>;
}) {
    const { roomId } = await params;

    return <RoomCanvas roomId={roomId} />;
}
