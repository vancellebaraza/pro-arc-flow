import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import {
  confirmGalleryVideos,
  createGalleryVideoUpload,
  deleteGalleryVideos,
} from "@/lib/gallery-video.functions";
import { MAX_VIDEO_BYTES, isVideoUrl, videoContentType } from "@/lib/media";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Film, Pencil, Trash2, UploadCloud, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage } from "@/lib/errorMessage";
import { getUserCached } from "@/lib/auth-cache";

const BUCKET = "gallery-images";
const MAX_PER_SIDE = 3;
const MAX_TEXT = 600;
const MAX_DIMENSION = 2000;

interface GallerySet {
  id: string;
  before_images: string[];
  after_images: string[];
  before_text: string;
  after_text: string;
  title: string;
  subtitle: string;
  before_heading: string;
  after_heading: string;
  footer_tags: string[];
  sort_order: number;
}

/** One photo or video on a side: already published (url) or still to be uploaded (file). */
type MediaEntry =
  { key: string; url: string; file?: never } | { key: string; file: File; url?: never };

interface Draft {
  title: string;
  subtitle: string;
  beforeHeading: string;
  afterHeading: string;
  beforeText: string;
  afterText: string;
  footerTags: string;
  sortOrder: string;
  before: MediaEntry[];
  after: MediaEntry[];
}

const emptyDraft = (): Draft => ({
  title: "",
  subtitle: "",
  beforeHeading: "",
  afterHeading: "",
  beforeText: "",
  afterText: "",
  footerTags: "",
  sortOrder: "0",
  before: [],
  after: [],
});

const existingMedia = (urls: string[]): MediaEntry[] => urls.map((url) => ({ key: url, url }));

const draftFrom = (set: GallerySet): Draft => ({
  title: set.title,
  subtitle: set.subtitle,
  beforeHeading: set.before_heading,
  afterHeading: set.after_heading,
  beforeText: set.before_text,
  afterText: set.after_text,
  footerTags: set.footer_tags.join(", "),
  sortOrder: String(set.sort_order),
  before: existingMedia(set.before_images),
  after: existingMedia(set.after_images),
});

/** The columns the form controls, without the media. */
const textColumns = (draft: Draft) => ({
  before_text: draft.beforeText.trim(),
  after_text: draft.afterText.trim(),
  title: draft.title.trim(),
  subtitle: draft.subtitle.trim(),
  before_heading: draft.beforeHeading.trim(),
  after_heading: draft.afterHeading.trim(),
  footer_tags: draft.footerTags
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 3),
  sort_order: Math.trunc(Number(draft.sortOrder)) || 0,
});

const IMAGE_EXT = /\.(avif|gif|jpe?g|png|webp)$/i;
const isImage = (file: File) => file.type.startsWith("image/") || IMAGE_EXT.test(file.name);
const isVideo = (file: File) => videoContentType(file) !== null;

const formatMB = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

// fetch() can't report upload progress, so videos go through XMLHttpRequest.
function putWithProgress(
  url: string,
  file: File,
  contentType: string,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Video upload failed (error ${xhr.status}). Please try again.`));
    xhr.onerror = () =>
      reject(new Error("The video could not be uploaded. Check your connection and try again."));
    xhr.send(file);
  });
}

function Thumb({ url, alt }: { url: string; alt: string }) {
  return isVideoUrl(url) ? (
    <video
      src={`${url}#t=0.1`}
      preload="metadata"
      muted
      playsInline
      aria-label={alt}
      className="aspect-square w-full object-cover"
    />
  ) : (
    <img src={url} alt={alt} className="aspect-square w-full object-cover" />
  );
}

// Phone photos are often 5-10 MB. Shrink and re-encode before upload so the
// public gallery loads fast. Falls back to the original file on any failure.
async function prepareImage(file: File): Promise<{ blob: Blob; ext: string; type: string }> {
  const original = {
    blob: file as Blob,
    ext: (file.name.split(".").pop() || "jpg").toLowerCase(),
    type: file.type || "image/jpeg",
  };
  if (file.type === "image/gif") return original;

  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return original;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    const toBlob = (type: string) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));

    let blob = await toBlob("image/webp");
    if (!blob || blob.type !== "image/webp") blob = await toBlob("image/jpeg");
    if (!blob || blob.size >= file.size) return original;

    return { blob, ext: blob.type === "image/webp" ? "webp" : "jpg", type: blob.type };
  } catch {
    return original;
  }
}

function pathFromUrl(url: string) {
  const marker = `/${BUCKET}/`;
  const i = url.indexOf(marker);
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length).split("?")[0]);
}

function MediaPreview({ entry, alt }: { entry: MediaEntry; alt: string }) {
  const [preview, setPreview] = useState(entry.url ?? "");

  useEffect(() => {
    if (!entry.file) {
      setPreview(entry.url);
      return;
    }
    const url = URL.createObjectURL(entry.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [entry]);

  if (!preview) return <div className="aspect-square w-full bg-muted" />;
  const video = entry.file ? isVideo(entry.file) : isVideoUrl(entry.url);

  return video ? (
    <>
      <video
        src={`${preview}#t=0.1`}
        preload="metadata"
        muted
        playsInline
        aria-label={alt}
        className="aspect-square w-full object-cover"
      />
      <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-xs font-medium text-white">
        <Film className="h-3 w-3" />
        {entry.file ? formatMB(entry.file.size) : "Video"}
      </span>
    </>
  ) : (
    <img src={preview} alt={alt} className="aspect-square w-full object-cover" />
  );
}

function SidePicker({
  label,
  entries,
  onChange,
  disabled,
}: {
  label: string;
  entries: MediaEntry[];
  onChange: (entries: MediaEntry[]) => void;
  disabled: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  function add(incoming: FileList | File[]) {
    const accepted: File[] = [];
    for (const file of Array.from(incoming)) {
      if (isImage(file)) {
        accepted.push(file);
      } else if (isVideo(file)) {
        if (file.size > MAX_VIDEO_BYTES) {
          toast.error(`${file.name} is ${formatMB(file.size)}. Videos can be at most 200 MB.`);
        } else {
          accepted.push(file);
        }
      } else {
        toast.error(`${file.name} isn't supported. Use photos, or MP4, WebM or MOV videos.`);
      }
    }
    if (accepted.length === 0) return;

    const room = MAX_PER_SIDE - entries.length;
    if (accepted.length > room) {
      toast.error(`${label} accepts up to ${MAX_PER_SIDE} photos or videos in total.`);
    }
    if (room > 0) {
      const added = accepted.slice(0, room).map((file) => ({ key: crypto.randomUUID(), file }));
      onChange([...entries, ...added]);
    }
  }

  function move(index: number, step: -1 | 1) {
    const next = entries.slice();
    [next[index], next[index + step]] = [next[index + step], next[index]];
    onChange(next);
  }

  const full = entries.length >= MAX_PER_SIDE;
  const control =
    "rounded-full bg-black/70 p-1 text-white transition-colors hover:bg-black disabled:opacity-40";

  return (
    <div>
      <div className="flex items-center justify-between">
        <Label className="text-sm font-medium">{label} photos or videos</Label>
        <span className="text-sm text-muted-foreground">
          {entries.length}/{MAX_PER_SIDE}
        </span>
      </div>

      {!full && (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragOver(false);
            if (!disabled && event.dataTransfer.files?.length) add(event.dataTransfer.files);
          }}
          onClick={() => !disabled && inputRef.current?.click()}
          className={`mt-2 flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed p-6 text-center transition ${
            dragOver ? "border-primary bg-primary/5" : "border-border bg-background"
          }`}
        >
          <UploadCloud className="h-6 w-6 text-muted-foreground" />
          <button type="button" disabled={disabled} className="text-sm font-medium">
            Drag photos or videos here, or click to browse
          </button>
          <p className="text-sm text-muted-foreground">Videos: MP4, WebM or MOV, up to 200 MB</p>
          <input
            ref={inputRef}
            type="file"
            accept="image/*,video/mp4,video/webm,video/quicktime,.mov"
            multiple
            aria-label={`Add ${label} photos or videos`}
            className="hidden"
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => {
              if (event.target.files?.length) add(event.target.files);
              event.target.value = "";
            }}
          />
        </div>
      )}

      {entries.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {entries.map((entry, i) => (
            <div key={entry.key} className="relative overflow-hidden rounded-lg border">
              <MediaPreview entry={entry} alt={`${label} item ${i + 1}`} />
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(entries.filter((_, idx) => idx !== i))}
                aria-label={`Remove ${label} item ${i + 1}`}
                className={`absolute right-1.5 top-1.5 ${control}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
              {entries.length > 1 && (
                <div className="absolute inset-x-1.5 bottom-1.5 flex justify-between">
                  <button
                    type="button"
                    disabled={disabled || i === 0}
                    onClick={() => move(i, -1)}
                    aria-label={`Move ${label} item ${i + 1} earlier`}
                    className={control}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={disabled || i === entries.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label={`Move ${label} item ${i + 1} later`}
                    className={control}
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The fields of one gallery post, used to publish a new one and to edit a published one. */
function GalleryForm({
  idPrefix,
  draft,
  setDraft,
  disabled,
}: {
  idPrefix: string;
  draft: Draft;
  setDraft: Dispatch<SetStateAction<Draft>>;
  disabled: boolean;
}) {
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const side = (which: "before" | "after") => {
    const label = which === "before" ? "Before" : "After";
    const heading = which === "before" ? "beforeHeading" : "afterHeading";
    const text = which === "before" ? "beforeText" : "afterText";
    return (
      <div className="space-y-4">
        <SidePicker
          label={label}
          entries={draft[which]}
          onChange={(entries) => set(which, entries)}
          disabled={disabled}
        />
        <div>
          <Label htmlFor={`${idPrefix}-${which}-heading`} className="text-sm font-medium">
            {label} heading
          </Label>
          <Input
            id={`${idPrefix}-${which}-heading`}
            value={draft[heading]}
            onChange={(event) => set(heading, event.target.value)}
            maxLength={60}
            placeholder={which === "before" ? "Damaged & Unsafe" : "Secure, Durable & Clean"}
            className="mt-2"
            disabled={disabled}
          />
        </div>
        <div>
          <Label htmlFor={`${idPrefix}-${which}-text`} className="text-sm font-medium">
            {label} description
          </Label>
          <Textarea
            id={`${idPrefix}-${which}-text`}
            value={draft[text]}
            onChange={(event) => set(text, event.target.value)}
            maxLength={MAX_TEXT}
            rows={4}
            placeholder="One point per line. Each line shows as a bullet."
            className="mt-2"
            disabled={disabled}
          />
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <Label htmlFor={`${idPrefix}-title`} className="text-sm font-medium">
            Project title
          </Label>
          <Input
            id={`${idPrefix}-title`}
            value={draft.title}
            onChange={(event) => set("title", event.target.value)}
            maxLength={80}
            placeholder="From Risk to Reliability"
            className="mt-2"
            disabled={disabled}
          />
        </div>
        <div>
          <Label htmlFor={`${idPrefix}-subtitle`} className="text-sm font-medium">
            Subtitle
          </Label>
          <Input
            id={`${idPrefix}-subtitle`}
            value={draft.subtitle}
            onChange={(event) => set("subtitle", event.target.value)}
            maxLength={140}
            placeholder="We don't just fix — we restore, protect and build for the long run."
            className="mt-2"
            disabled={disabled}
          />
        </div>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        {side("before")}
        {side("after")}
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-[1fr_12rem]">
        <div>
          <Label htmlFor={`${idPrefix}-footer`} className="text-sm font-medium">
            Footer tags (up to 3, separated by commas)
          </Label>
          <Input
            id={`${idPrefix}-footer`}
            value={draft.footerTags}
            onChange={(event) => set("footerTags", event.target.value)}
            placeholder="Safer communities, Better infrastructure, Lasting solutions"
            className="mt-2"
            disabled={disabled}
          />
        </div>
        <div>
          <Label htmlFor={`${idPrefix}-order`} className="text-sm font-medium">
            Display order
          </Label>
          <Input
            id={`${idPrefix}-order`}
            type="number"
            step="1"
            value={draft.sortOrder}
            onChange={(event) => set("sortOrder", event.target.value)}
            className="mt-2"
            disabled={disabled}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            Lower numbers show first. Equal numbers: newest first.
          </p>
        </div>
      </div>
    </>
  );
}

export default function GalleryManager() {
  const [sets, setSets] = useState<GallerySet[]>([]);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [videoProgress, setVideoProgress] = useState<number | null>(null);

  const requestVideoUpload = useServerFn(createGalleryVideoUpload);
  const confirmVideos = useServerFn(confirmGalleryVideos);
  const removeVideos = useServerFn(deleteGalleryVideos);

  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editDraft, setEditDraft] = useState<Draft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const busy = publishing || saving;

  async function load() {
    const { data, error } = await supabase
      .from("gallery_sets")
      .select(
        "id,before_images,after_images,before_text,after_text,title,subtitle,before_heading,after_heading,footer_tags,sort_order",
      )
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });

    if (error) {
      toast.error(errorMessage(error, "Unable to load the gallery."));
      setSets([]);
    } else {
      setSets((data ?? []) as GallerySet[]);
    }
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function uploadImage(file: File, userId: string, uploadedPaths: string[]) {
    const { blob, ext, type } = await prepareImage(file);
    const path = `gallery/${userId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(path, blob, { contentType: type, cacheControl: "31536000" });
    if (error) throw error;
    uploadedPaths.push(path);
    return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }

  async function uploadVideo(
    file: File,
    uploadedVideos: string[],
    onProgress: (fraction: number) => void,
  ) {
    const contentType = videoContentType(file);
    if (!contentType) throw new Error(`${file.name} is not a supported video.`);

    const { uploadUrl, publicUrl } = await requestVideoUpload({
      data: { contentType, size: file.size },
    });
    await putWithProgress(uploadUrl, file, contentType, onProgress);
    uploadedVideos.push(publicUrl);
    return publicUrl;
  }

  // Photos upload in parallel. Videos upload one at a time so a phone on mobile
  // data isn't sending several large files at once. Published media keeps its url.
  async function uploadMedia(
    before: MediaEntry[],
    after: MediaEntry[],
    userId: string,
    uploadedPaths: string[],
    uploadedVideos: string[],
  ) {
    const results = {
      before: before.map((entry) => entry.url ?? ""),
      after: after.map((entry) => entry.url ?? ""),
    };
    const jobs = (["before", "after"] as const).flatMap((side) =>
      (side === "before" ? before : after).flatMap((entry, index) =>
        entry.file ? [{ side, index, file: entry.file }] : [],
      ),
    );

    // Wait for every photo, even after a failure, so cleanup sees all uploaded files.
    const photos = await Promise.allSettled(
      jobs
        .filter((job) => !isVideo(job.file))
        .map(async (job) => {
          results[job.side][job.index] = await uploadImage(job.file, userId, uploadedPaths);
        }),
    );
    const failed = photos.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;

    const videoJobs = jobs.filter((job) => isVideo(job.file));
    for (let i = 0; i < videoJobs.length; i += 1) {
      const job = videoJobs[i];
      setVideoProgress(i / videoJobs.length);
      results[job.side][job.index] = await uploadVideo(job.file, uploadedVideos, (fraction) =>
        setVideoProgress((i + fraction) / videoJobs.length),
      );
    }

    if (uploadedVideos.length > 0) await confirmVideos({ data: { urls: uploadedVideos } });

    return results;
  }

  // Deletes stored files that no gallery post refers to any more. If the posts
  // cannot be read, nothing is deleted.
  async function deleteUnusedMedia(urls: string[]) {
    if (urls.length === 0) return;
    const [posts, items] = await Promise.all([
      supabase.from("gallery_sets").select("before_images,after_images"),
      supabase.from("gallery_items").select("image_url,after_image_url"),
    ]);
    if (posts.error) throw posts.error;
    if (items.error) throw items.error;

    const keyOf = (url: string) => (isVideoUrl(url) ? url : (pathFromUrl(url) ?? url));
    const used = new Set(
      [
        ...(posts.data ?? []).flatMap((row) => [...row.before_images, ...row.after_images]),
        ...(items.data ?? []).flatMap((row) => [row.image_url, row.after_image_url]),
      ]
        .filter((url): url is string => Boolean(url))
        .map(keyOf),
    );
    const unused = urls.filter((url) => !used.has(keyOf(url)));

    const paths = unused
      .filter((url) => !isVideoUrl(url))
      .map(pathFromUrl)
      .filter((p): p is string => Boolean(p));
    if (paths.length > 0) {
      const { error } = await supabase.storage.from(BUCKET).remove(paths);
      if (error) throw error;
    }

    const videos = unused.filter(isVideoUrl);
    if (videos.length > 0) await removeVideos({ data: { urls: videos } });
  }

  const publicUrls = (paths: string[]) =>
    paths.map((path) => supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl);

  const hasBothSides = (value: Draft) => value.before.length > 0 && value.after.length > 0;

  /** Uploads the new media of a draft, writes the row, and removes the uploads if either fails. */
  async function writePost(
    value: Draft,
    write: (
      media: { before_images: string[]; after_images: string[] },
      userId: string,
    ) => Promise<void>,
  ) {
    const uploaded: string[] = [];
    const uploadedVideos: string[] = [];
    try {
      const { data: userData } = await getUserCached();
      if (!userData.user) throw new Error("You must be signed in.");

      const { before, after } = await uploadMedia(
        value.before,
        value.after,
        userData.user.id,
        uploaded,
        uploadedVideos,
      );
      await write({ before_images: before, after_images: after }, userData.user.id);
    } catch (error) {
      // Don't leave orphaned files behind if the upload or write failed.
      await deleteUnusedMedia([...publicUrls(uploaded), ...uploadedVideos]).catch(() => undefined);
      throw error;
    } finally {
      setVideoProgress(null);
    }
  }

  async function publish() {
    if (!hasBothSides(draft)) {
      toast.error("Add at least one before item and one after item.");
      return;
    }

    setPublishing(true);
    try {
      await writePost(draft, async (media, userId) => {
        const { error } = await supabase
          .from("gallery_sets")
          .insert({ ...textColumns(draft), ...media, created_by: userId });
        if (error) throw error;
      });

      toast.success("Project added to the gallery.");
      setDraft(emptyDraft());
      void load();
    } catch (error) {
      toast.error(errorMessage(error, "Unable to publish this project."));
    } finally {
      setPublishing(false);
    }
  }

  function openEditor(set: GallerySet) {
    setEditingId(set.id);
    setEditDraft(draftFrom(set));
    setEditOpen(true);
  }

  async function saveEdit() {
    const id = editingId;
    if (!id) return;
    if (!hasBothSides(editDraft)) {
      toast.error("Keep at least one before item and one after item.");
      return;
    }

    setSaving(true);
    try {
      let removed: string[] = [];
      await writePost(editDraft, async (media) => {
        // Read the stored media now, in case it changed since the dialog opened.
        const current = await supabase
          .from("gallery_sets")
          .select("before_images,after_images")
          .eq("id", id)
          .single();
        if (current.error) throw current.error;

        const { data, error } = await supabase
          .from("gallery_sets")
          .update({ ...textColumns(editDraft), ...media })
          .eq("id", id)
          .select("id");
        if (error) throw error;
        if (!data?.length) throw new Error("This post was not updated. Reload and try again.");

        const kept = new Set([...media.before_images, ...media.after_images]);
        removed = [...current.data.before_images, ...current.data.after_images].filter(
          (url) => !kept.has(url),
        );
      });

      setEditOpen(false);
      toast.success("Gallery post updated.");
      await deleteUnusedMedia(removed).catch((error) =>
        toast.error(errorMessage(error, "Saved, but a removed file could not be deleted.")),
      );
      void load();
    } catch (error) {
      toast.error(errorMessage(error, "Unable to save this post."));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(set: GallerySet) {
    if (!window.confirm("Delete this before/after project from the gallery?")) return;

    const { error } = await supabase.from("gallery_sets").delete().eq("id", set.id);
    if (error) {
      toast.error(errorMessage(error, "Unable to delete this project."));
      return;
    }
    setSets((current) => current.filter((item) => item.id !== set.id));
    toast.success("Project removed.");

    await deleteUnusedMedia([...set.before_images, ...set.after_images]).catch((cleanupError) =>
      toast.error(errorMessage(cleanupError, "A file of this project could not be deleted.")),
    );
  }

  const progressLabel = (working: string) =>
    videoProgress !== null ? `Uploading video… ${Math.round(videoProgress * 100)}%` : working;

  return (
    <section className="mt-5 rounded-xl border bg-card p-5">
      <h2 className="font-display text-xl font-bold">Photo gallery</h2>
      <p className="text-sm text-muted-foreground">
        Each project shows on the public gallery page as one before/after slide. Add 1 to 3 photos
        or videos for each side (3 in total per side) and a short description under each.
      </p>

      <div className="mt-5">
        <GalleryForm idPrefix="gallery" draft={draft} setDraft={setDraft} disabled={busy} />
      </div>

      <Button
        type="button"
        onClick={publish}
        disabled={busy || !hasBothSides(draft)}
        className="mt-5"
      >
        {publishing ? progressLabel("Publishing…") : "Publish to gallery"}
      </Button>

      <div className="mt-8">
        <h3 className="text-sm font-medium text-muted-foreground">Published projects</h3>

        {loading ? (
          <p className="mt-3 text-sm text-muted-foreground">Loading projects…</p>
        ) : sets.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No projects yet.</p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sets.map((set) => (
              <div
                key={set.id}
                className="relative overflow-hidden rounded-lg border bg-background"
              >
                <div className="grid grid-cols-2">
                  <Thumb url={set.before_images[0]} alt="Before" />
                  <Thumb url={set.after_images[0]} alt="After" />
                </div>
                <div className="space-y-1 p-3 text-sm text-muted-foreground">
                  {set.title && (
                    <p className="truncate text-sm font-medium text-foreground">{set.title}</p>
                  )}
                  <p className="line-clamp-2">
                    <span className="font-medium text-foreground">Before:</span>{" "}
                    {set.before_text || "—"} ({set.before_images.length} item
                    {set.before_images.length > 1 ? "s" : ""})
                  </p>
                  <p className="line-clamp-2">
                    <span className="font-medium text-foreground">After:</span>{" "}
                    {set.after_text || "—"} ({set.after_images.length} item
                    {set.after_images.length > 1 ? "s" : ""})
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => openEditor(set)}
                  aria-label={`Edit ${set.title || "project"}`}
                  className="absolute right-11 top-2 h-7 px-2"
                >
                  <Pencil className="mr-1 h-3.5 w-3.5" />
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="icon"
                  disabled={busy}
                  onClick={() => handleDelete(set)}
                  aria-label="Delete project"
                  className="absolute right-2 top-2 h-7 w-7"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Closing the dialog throws the draft away; it is rebuilt from the post on every open. */}
      <Dialog open={editOpen} onOpenChange={(open) => !saving && setEditOpen(open)}>
        <DialogContent
          className="edit-dialog max-h-[90dvh] max-w-3xl overflow-y-auto"
          onInteractOutside={(event) => event.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>Edit gallery post</DialogTitle>
            <DialogDescription>
              Changes show on the public gallery after you save.
            </DialogDescription>
          </DialogHeader>
          <div className="min-w-0">
            <GalleryForm
              idPrefix="gallery-edit"
              draft={editDraft}
              setDraft={setEditDraft}
              disabled={saving}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setEditOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" onClick={saveEdit} disabled={busy || !hasBothSides(editDraft)}>
              {saving ? progressLabel("Saving…") : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
