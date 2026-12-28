import { revalidatePath, revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

// Strapi webhook: POST /api/revalidate with "Authorization: Bearer <REVALIDATE_SECRET>"
// (or ?secret=<REVALIDATE_SECRET>, used by server/scripts/youtube-sync.ts)
// Body (from Strapi lifecycle hook or webhook): { model, entry }
export async function POST(request: NextRequest) {
  const secret = request.nextUrl.searchParams.get("secret");
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const expected = process.env.REVALIDATE_SECRET;

  if (!expected || (secret !== expected && bearer !== expected)) {
    return NextResponse.json({ message: "Invalid token" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const model: string = body?.model ?? body?.event ?? "";
    const entry = body?.entry ?? body?.data ?? {};

    // Signups change no page
    if (model === "newsletter-signup") {
      return NextResponse.json({ revalidated: false });
    }

    if (model.includes("comment") || model.includes("thread")) {
      // Revalidate the specific responsa or blog page the comment belongs to
      const responsaSlug: string | undefined = entry?.responsaSlug;
      const blogSlug: string | undefined = entry?.blogSlug;

      if (responsaSlug) revalidatePath(`/responsa/${responsaSlug}`);
      if (blogSlug) revalidatePath(`/blog/${blogSlug}`);
    } else if (model.includes("responsa")) {
      const slug: string | undefined = entry?.slug;
      if (slug) {
        revalidatePath(`/responsa/${slug}`);
      }
      revalidatePath("/");
      revalidatePath("/responsa");
    } else if (model.includes("writing")) {
      const slug: string | undefined = entry?.slug;
      if (slug) {
        revalidatePath(`/writings/${slug}`);
      }
      revalidatePath("/writings");
    } else if (model.includes("playlist")) {
      const slug: string | undefined = entry?.slug ?? entry?.youtubeId;
      if (slug) {
        revalidatePath(`/playlists/${slug}`);
      }
      revalidatePath("/");
      revalidatePath("/playlists");
      revalidatePath("/api/playlists-paginated");
      revalidateTag("playlists", "max");
    } else if (model.includes("video")) {
      const playlistSlug: string | undefined =
        entry?.playlist?.slug ?? entry?.playlist?.youtubeId;
      const videoSlug: string | undefined = entry?.slug ?? entry?.videoId;
      if (playlistSlug && videoSlug) {
        revalidatePath(`/playlists/${playlistSlug}/${videoSlug}`);
      }
      if (playlistSlug) {
        revalidatePath(`/playlists/${playlistSlug}`);
      }
      revalidatePath("/");
      revalidatePath("/playlists");
      revalidateTag("playlists", "max");
    } else if (model.includes("blog")) {
      const slug: string | undefined = entry?.slug;
      if (slug) {
        revalidatePath(`/blog/${slug}`);
      }
      revalidatePath("/");
      revalidatePath("/blog");
    } else if (model.includes("term")) {
      const slug: string | undefined = entry?.slug;
      if (slug) {
        revalidatePath(`/terms/${slug}`);
      }
      revalidatePath("/terms");
    } else if (model.includes("banner") || model.includes("global") || model.includes("home-page") || model.includes("homepage")) {
      // Only the shared shell needs refresh for these single types
      revalidatePath("/", "layout");
    } else {
      // Unknown model: refresh listings only — avoid full-layout blast radius
      revalidatePath("/");
      revalidatePath("/blog");
      revalidatePath("/responsa");
      revalidatePath("/playlists");
      revalidatePath("/writings");
      revalidatePath("/terms");
    }

    return NextResponse.json({ revalidated: true });
  } catch {
    return NextResponse.json({ message: "Error revalidating" }, { status: 500 });
  }
}
