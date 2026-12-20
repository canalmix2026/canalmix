export type HelpVideo = {
  id: string;
  youtubeVideoId: string;
  title: string;
  caption: string | null;
  sortOrder: number;
  isPublished: boolean;
  isShort: boolean;
  createdAt: string;
  updatedAt: string;
};

export type HelpVideosResult = {
  status: "ready" | "not-configured" | "error";
  videos: HelpVideo[];
};
