import type {
  CommentEvidence,
  SearchThesis,
  VideoEvidence,
} from "./schema";
import { evidenceSignalScore } from "./scoring";

type YouTubeSearchItem = {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    description?: string;
    channelId?: string;
    channelTitle?: string;
    publishedAt?: string;
  };
};

type YouTubeVideoItem = {
  id?: string;
  snippet?: YouTubeSearchItem["snippet"];
  contentDetails?: { duration?: string };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
    commentCount?: string;
  };
};

type YouTubeChannelItem = {
  id?: string;
  statistics?: {
    subscriberCount?: string;
    videoCount?: string;
    hiddenSubscriberCount?: boolean;
  };
};

type YouTubeCommentItem = {
  id?: string;
  snippet?: {
    topLevelComment?: {
      id?: string;
      snippet?: {
        textDisplay?: string;
        likeCount?: number;
        publishedAt?: string;
      };
    };
  };
};

function numberFromApi(value?: string) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function chunks<T>(items: T[], size: number) {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

function decodeHtml(value: string) {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

async function youtubeGet<T>(
  path: string,
  params: Record<string, string>,
  apiKey: string,
): Promise<T> {
  const query = new URLSearchParams({ ...params, key: apiKey });
  const response = await fetch(
    `https://www.googleapis.com/youtube/v3/${path}?${query.toString()}`,
    { cache: "no-store" },
  );
  const body = (await response.json()) as T & {
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(
      body.error?.message || `YouTube API request failed (${response.status})`,
    );
  }
  return body;
}

function publishedAfter(months: number) {
  const date = new Date();
  date.setUTCMonth(date.getUTCMonth() - months);
  return date.toISOString();
}

async function collectComments(
  videoId: string,
  apiKey: string,
): Promise<CommentEvidence[]> {
  try {
    const response = await youtubeGet<{ items?: YouTubeCommentItem[] }>(
      "commentThreads",
      {
        part: "snippet",
        videoId,
        maxResults: "12",
        order: "relevance",
        textFormat: "plainText",
      },
      apiKey,
    );

    return (response.items ?? [])
      .map((item, index) => {
        const comment = item.snippet?.topLevelComment?.snippet;
        return {
          id: `comment:${item.snippet?.topLevelComment?.id || `${videoId}:${index}`}`,
          text: decodeHtml(comment?.textDisplay ?? "").slice(0, 700),
          likes: comment?.likeCount ?? 0,
          publishedAt: comment?.publishedAt ?? "",
        };
      })
      .filter((item) => item.text.length > 0)
      .slice(0, 8);
  } catch {
    // Comments may be disabled. The video remains valid quantitative evidence.
    return [];
  }
}

export async function collectYouTubeEvidence({
  queries,
  apiKey,
  targetMarkets,
  recencyMonths,
  videosPerSearch,
}: {
  queries: SearchThesis[];
  apiKey: string;
  targetMarkets: string[];
  recencyMonths: number;
  videosPerSearch: number;
}) {
  const searchMatches = new Map<
    string,
    { query: string; snippet: YouTubeSearchItem["snippet"] }
  >();
  const regionCode =
    targetMarkets
      .map((market) => market.toUpperCase())
      .find((market) => /^[A-Z]{2}$/.test(market)) ?? "US";

  for (const thesis of queries) {
    const response = await youtubeGet<{ items?: YouTubeSearchItem[] }>(
      "search",
      {
        part: "snippet",
        type: "video",
        q: thesis.query,
        maxResults: String(videosPerSearch),
        order: "relevance",
        relevanceLanguage: "en",
        regionCode,
        publishedAfter: publishedAfter(recencyMonths),
        safeSearch: "moderate",
      },
      apiKey,
    );
    for (const item of response.items ?? []) {
      const videoId = item.id?.videoId;
      if (videoId && !searchMatches.has(videoId)) {
        searchMatches.set(videoId, {
          query: thesis.query,
          snippet: item.snippet,
        });
      }
    }
  }

  const videoIds = [...searchMatches.keys()];
  if (!videoIds.length) return [];

  const videoItems: YouTubeVideoItem[] = [];
  for (const batch of chunks(videoIds, 50)) {
    const response = await youtubeGet<{ items?: YouTubeVideoItem[] }>(
      "videos",
      {
        part: "snippet,statistics,contentDetails",
        id: batch.join(","),
        maxResults: "50",
      },
      apiKey,
    );
    videoItems.push(...(response.items ?? []));
  }

  const channelIds = [
    ...new Set(
      videoItems
        .map((item) => item.snippet?.channelId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const channelItems: YouTubeChannelItem[] = [];
  for (const batch of chunks(channelIds, 50)) {
    const response = await youtubeGet<{ items?: YouTubeChannelItem[] }>(
        "channels",
        {
          part: "statistics",
          id: batch.join(","),
          maxResults: "50",
        },
        apiKey,
      );
    channelItems.push(...(response.items ?? []));
  }
  const channels = new Map(
    channelItems.map((item) => [item.id, item.statistics]),
  );

  const evidence: VideoEvidence[] = videoItems.map((item) => {
    const videoId = item.id ?? "";
    const match = searchMatches.get(videoId);
    const stats = item.statistics;
    const channelStats = channels.get(item.snippet?.channelId);
    const subscribers = channelStats?.hiddenSubscriberCount
      ? null
      : channelStats?.subscriberCount
        ? numberFromApi(channelStats.subscriberCount)
        : null;
    const views = numberFromApi(stats?.viewCount);
    const publishedAt =
      item.snippet?.publishedAt ?? match?.snippet?.publishedAt ?? "";
    const ageDays = Math.max(
      1,
      (Date.now() - new Date(publishedAt).getTime()) / 86_400_000,
    );

    return {
      id: `video:${videoId}`,
      videoId,
      query: match?.query ?? "",
      title: decodeHtml(item.snippet?.title ?? match?.snippet?.title ?? ""),
      description: decodeHtml(
        item.snippet?.description ?? match?.snippet?.description ?? "",
      ).slice(0, 800),
      url: `https://www.youtube.com/watch?v=${videoId}`,
      channelId: item.snippet?.channelId ?? "",
      channelTitle: decodeHtml(item.snippet?.channelTitle ?? ""),
      publishedAt,
      duration: item.contentDetails?.duration ?? "",
      views,
      likes: numberFromApi(stats?.likeCount),
      commentCount: numberFromApi(stats?.commentCount),
      subscribers,
      channelVideoCount: channelStats?.videoCount
        ? numberFromApi(channelStats.videoCount)
        : null,
      viewsPerDay: Math.round(views / ageDays),
      subscriberViewRatio:
        subscribers && subscribers > 0
          ? Number((views / subscribers).toFixed(2))
          : null,
      comments: [],
    };
  });

  const commentTargets = [...evidence]
    .sort((a, b) => evidenceSignalScore(b) - evidenceSignalScore(a))
    .slice(0, 15);
  const commentsByVideo = new Map<string, CommentEvidence[]>();

  // Keep this sequential to avoid spiking the API and to make quota use obvious.
  for (const item of commentTargets) {
    commentsByVideo.set(
      item.videoId,
      await collectComments(item.videoId, apiKey),
    );
  }

  return evidence
    .map((item) => ({
      ...item,
      comments: commentsByVideo.get(item.videoId) ?? [],
    }))
    .sort((a, b) => evidenceSignalScore(b) - evidenceSignalScore(a));
}
