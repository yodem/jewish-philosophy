import { assertNoStrapiError, fetchAPI } from "@/utils/fetchApi";
import { BASE_URL } from "../../consts";
import qs from "qs";
import { sortPlaylistsByLatestActivity } from "@/lib/playlist-activity";
import { Blog, Playlist, Writing, Term } from "@/types";

const playlistPopulate = {
  videos: {
    filters: {
      title: {
        $ne: "Private video",
      },
    },
    populate: "*",
  },
} as const;


const homePageQuery = qs.stringify({
  populate: {
    blocks: {
      populate: '*'
    }
  }
});

export async function getHomePage() {
  const path = "/api/home-page";
  const url = new URL(path, BASE_URL);
  url.search = homePageQuery;

  return await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 * 14 } });
}

const pageBySlugQuery = (slug: string) =>
  qs.stringify({
    filters: {
      slug: {
        $eqi: slug,
      },
    },
    populate: {
      blocks: {
        populate: '*'
      },
    },
  });

export async function getPageBySlug(slug: string) {
  const path = "/api/pages";
  const url = new URL(path, BASE_URL);
  url.search = pageBySlugQuery(slug);
  return await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 * 7 } });
}

const globalSettingQuery = qs.stringify({
  populate: {
    header: {
      populate: {
        logo: {
          populate: {
            image: true
          }
        },
        navigation: true,
        cta: true
      }
    },
    footer: {
      populate: '*'
    }
  }
});

export async function getGlobalSettings() {
  const path = "/api/global";
  const url = new URL(path, BASE_URL);
  url.search = globalSettingQuery;
  return fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 * 30 } });
}

export async function getBanner() {
  const path = "/api/banner";
  const url = new URL(path, BASE_URL);
  // Long TTL: banner rarely changes; Strapi webhook revalidates layout on update.
  // Short TTL here forces root-layout ISR rewrites across the whole site.
  return fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 } });
}

const allPlaylistsQuery = qs.stringify({
  populate: {
    videos: {
      filters: {
        title: {
          $ne: 'Private video'
        }
      },
      populate: '*'
    }
  },
  pagination: {
    pageSize: 100
  }
});

export async function getAllPlaylists() {
  const path = "/api/playlists";
  const url = new URL(path, BASE_URL);
  url.search = allPlaylistsQuery;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 * 7 } });
  
  return res.data
}

const PLAYLISTS_REVALIDATE_SECONDS = 60 * 60; // 1h; daily YouTube sync + /api/revalidate also refresh

async function fetchPlaylistsPage(page: number, pageSize: number) {
  const query = qs.stringify({
    populate: {
      videos: {
        filters: {
          title: {
            $ne: 'Private video'
          }
        },
        populate: '*',
      }
    },
    pagination: {
      page,
      pageSize
    }
  });
  const path = "/api/playlists";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, {
    method: "GET",
    next: { revalidate: PLAYLISTS_REVALIDATE_SECONDS, tags: ["playlists"] },
  });

  return (res.data || []) as Playlist[];
}

/** Fetches all playlists (paginates beyond 100 limit, includes videos) */
export async function getAllPlaylistsForSitemap() {
  const pageSize = 100;
  let page = 1;
  let allPlaylists: Playlist[] = [];

  while (true) {
    const playlists = await fetchPlaylistsPage(page, pageSize);
    allPlaylists = allPlaylists.concat(playlists);
    if (playlists.length < pageSize) break;
    page++;
  }

  return allPlaylists;
}

export async function getPlaylistsPaginated(page: number = 1, pageSize: number = 12) {
  const allPlaylists = await getAllPlaylistsForSitemap();
  const visible = allPlaylists.filter((playlist) => !playlist.slug?.startsWith("--"));
  const sorted = sortPlaylistsByLatestActivity(visible);
  return sorted.slice((page - 1) * pageSize, page * pageSize);
}

export async function getPlaylistBySlug(slug: string) {
  const path = "/api/playlists";
  const fetchOpts = { method: "GET" as const, next: { revalidate: 0 } }; // no cache - avoid stale 404s

  const bySlugQuery = qs.stringify({
    filters: { slug: { $eqi: slug } },
    populate: playlistPopulate,
  });
  const bySlugUrl = new URL(path, BASE_URL);
  bySlugUrl.search = bySlugQuery;
  const bySlugRes = await fetchAPI(bySlugUrl.href, fetchOpts);
  assertNoStrapiError(bySlugRes, `getPlaylistBySlug(${slug})`);
  if (Array.isArray(bySlugRes.data) && bySlugRes.data.length > 0) {
    return bySlugRes.data[0];
  }

  // Fallback: many Hebrew playlists use youtubeId as the public slug
  const byYoutubeQuery = qs.stringify({
    filters: { youtubeId: { $eq: slug } },
    populate: playlistPopulate,
  });
  const byYoutubeUrl = new URL(path, BASE_URL);
  byYoutubeUrl.search = byYoutubeQuery;
  const byYoutubeRes = await fetchAPI(byYoutubeUrl.href, fetchOpts);
  assertNoStrapiError(byYoutubeRes, `getPlaylistBySlug(youtubeId=${slug})`);
  if (!Array.isArray(byYoutubeRes.data) || byYoutubeRes.data.length === 0) {
    return null;
  }
  return byYoutubeRes.data[0];
}

export async function getPlaylistVideosPaginated(playlistId: number, page: number = 1, pageSize: number = 12) {
  const query = qs.stringify({
    filters: {
      playlist: {
        id: { $eq: playlistId }
      },
      title: {
        $ne: 'Private video'
      }
    },
    populate: '*',
    pagination: {
      page,
      pageSize
    },
    sort: ['createdAt:asc'] // Maintain video order in playlist
  });
  const path = "/api/videos";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 * 7 } });
  
  return res.data || [];
}

export async function getAllPlaylistVideos(playlistId: number) {
  const query = qs.stringify({
    filters: {
      playlist: {
        id: { $eq: playlistId }
      },
      title: {
        $ne: 'Private video'
      }
    },
    populate: '*',
    pagination: {
      pageSize: 100 // Get up to 100 videos in one call
    },
    sort: ['createdAt:asc'] // Maintain video order in playlist
  });
  const path = "/api/videos";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 * 7 } });
  
  return res.data || [];
}

export async function getVideoBySlug(slug: string) {
  const path = "/api/videos";
  const fetchOpts = { method: "GET" as const, next: { revalidate: 0 } }; // no cache - avoid stale 404s
  const baseFilters = { title: { $ne: "Private video" } };

  const bySlugQuery = qs.stringify({
    filters: { slug: { $eqi: slug }, ...baseFilters },
    populate: "*",
  });
  const bySlugUrl = new URL(path, BASE_URL);
  bySlugUrl.search = bySlugQuery;
  const bySlugRes = await fetchAPI(bySlugUrl.href, fetchOpts);
  assertNoStrapiError(bySlugRes, `getVideoBySlug(${slug})`);
  if (Array.isArray(bySlugRes.data) && bySlugRes.data.length > 0) {
    return bySlugRes.data[0];
  }

  const byVideoIdQuery = qs.stringify({
    filters: { videoId: { $eq: slug }, ...baseFilters },
    populate: "*",
  });
  const byVideoIdUrl = new URL(path, BASE_URL);
  byVideoIdUrl.search = byVideoIdQuery;
  const byVideoIdRes = await fetchAPI(byVideoIdUrl.href, fetchOpts);
  assertNoStrapiError(byVideoIdRes, `getVideoBySlug(videoId=${slug})`);
  if (!Array.isArray(byVideoIdRes.data) || byVideoIdRes.data.length === 0) {
    return null;
  }
  return byVideoIdRes.data[0];
}

export async function getVideosPaginated(page: number = 1, pageSize: number = 12) {
  const query = qs.stringify({
    filters: {
      title: {
        $ne: 'Private video'
      }
    },
    populate: '*',
    pagination: {
      page,
      pageSize
    }
  });
  const path = "/api/videos";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 * 7 } });
  
  return res.data || [];
}

// Blog queries — explicit media + relations (populate: '*' can omit media in some Strapi setups)
const blogPopulate = {
  coverImage: true,
  author: true,
  categories: true,
};

const allBlogsQuery = qs.stringify({
  populate: blogPopulate,
  sort: ['publishedAt:desc'],
  pagination: {
    pageSize: 100
  }
});

export async function getAllBlogs(): Promise<Blog[]> {
  const path = "/api/blogs";
  const url = new URL(path, BASE_URL);
  url.search = allBlogsQuery;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 0 } });
  
  return res.data
}

/** Fetches all blogs for sitemap (paginates beyond 100 limit) */
export async function getAllBlogsForSitemap(): Promise<Blog[]> {
  const pageSize = 100;
  let page = 1;
  let allBlogs: Blog[] = [];
  let hasMore = true;

  while (hasMore) {
    const blogs = await getBlogsPaginated(page, pageSize);
    allBlogs = allBlogs.concat(blogs);
    hasMore = blogs.length === pageSize;
    page++;
  }

  return allBlogs;
}

export async function getBlogsPaginated(page: number = 1, pageSize: number = 12, revalidateSeconds = 0): Promise<Blog[]> {
  const query = qs.stringify({
    populate: blogPopulate,
    sort: ['publishedAt:desc'],
    pagination: {
      page,
      pageSize
    }
  });
  const path = "/api/blogs";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: revalidateSeconds } });
  
  return res.data || [];
}

export async function getBlogBySlug(slug: string) {
  const query = qs.stringify({
    filters: {
      slug: { $eqi: slug },
    },
    populate: blogPopulate,
  });
  const path = "/api/blogs";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 0 } }); // no cache - always fetch fresh for real-time view count
  assertNoStrapiError(res, `getBlogBySlug(${slug})`);
  if (!Array.isArray(res.data) || res.data.length === 0) return null;

  return res.data[0];
}



// Responsa queries
const responsaPageQuery = qs.stringify({
  populate: {
    heroSection: {
      populate: '*'
    }
  }
});

export async function getResponsaPage() {
  const path = "/api/responsa-page";
  const url = new URL(path, BASE_URL);
  url.search = responsaPageQuery;
  return await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 * 3 } }); 
}

export async function getAllResponsas(page = 1, pageSize = 10, search = '', sortBy: 'recent' | 'popular' = 'recent', revalidateSeconds = 60) {
  // Determine sort order based on sortBy parameter
  let sort: string[];
  switch (sortBy) {
    case 'popular':
      sort = ['views:desc'];
      break;
    case 'recent':
    default:
      sort = ['createdAt:desc'];
      break;
  }

  const query = qs.stringify({
    populate: {
      categories: true,
      comments: {
        filters: {
          publishedAt: { $notNull: true }
        },
        populate: { threads: true }
      }
    },
    filters: {
      publishedAt: { $notNull: true },
      ...(search ? {
        title: {
          $containsi: search
        }
      } : {})
    },
    sort,
    pagination: {
      page,
      pageSize
    }
  });
  
  const path = "/api/responsas";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: revalidateSeconds } });
  
  return {
    data: res.data,
    meta: res.meta
  };
}

/** Fetches all responsas for sitemap (paginates beyond 100 limit) */
export async function getAllResponsasForSitemap() {
  const pageSize = 100;
  let page = 1;
  let allResponsas: Awaited<ReturnType<typeof getAllResponsas>>['data'] = [];
  let pageCount = 1;

  while (page <= pageCount) {
    const { data, meta } = await getAllResponsas(page, pageSize, '', 'recent', 60 * 60 * 12);
    allResponsas = allResponsas.concat(data || []);
    pageCount = meta?.pagination?.pageCount ?? 1;
    page++;
  }

  return allResponsas;
}

export async function getResponsaBySlug(slug: string) {
  const query = qs.stringify({
    filters: {
      slug: { $eqi: slug },
      publishedAt: { $notNull: true },
    },
    populate: {
      categories: true,
      writings: {
        populate: ['author', 'categories']
      },
      comments: {
        filters: {
          publishedAt: { $notNull: true }
        },
        sort: ['createdAt:asc'],
        populate: {
          writings: {
            populate: ['author', 'categories']
          },
          videos: {
            populate: ['playlist']
          },
          responsas: {
            populate: ['categories']
          },
          threads: {
            filters: {
              publishedAt: { $notNull: true }
            },
            sort: ['createdAt:asc'],
            populate: {
              writings: {
                populate: ['author', 'categories']
              },
              videos: {
                populate: ['playlist']
              },
              responsas: {
                populate: ['categories']
              }
            },
            fields: ['id', 'documentId', 'slug', 'answer', 'answerer', 'createdAt', 'updatedAt', 'publishedAt', 'parentCommentSlug', 'responsaSlug', 'blogSlug']
          }
        }
      }
    },
  });
  const path = "/api/responsas";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 0 } }); // no cache - always fetch fresh
  assertNoStrapiError(res, `getResponsaBySlug(${slug})`);
  if (!Array.isArray(res.data) || res.data.length === 0) return null;

  return res.data[0];
}

export async function createComment(data: { answer: string; answerer: string; responsaSlug?: string; blogSlug?: string; submissionKey?: string }) {
  const path = "/api/comments";
  const url = new URL(path, BASE_URL);
  
  const result = await fetchAPI(url.href, { 
    method: "POST",
    body: { data }
  });
  
  return result;
}

export async function createThread(data: { answer: string; answerer: string; parentCommentSlug: string; responsaSlug?: string; blogSlug?: string; submissionKey?: string }) {
  const path = "/api/threads";
  const url = new URL(path, BASE_URL);

  const result = await fetchAPI(url.href, {
    method: "POST",
    body: { data }
  });

  return result;
}

export async function getBlogCommentsBySlug(slug: string) {
  const query = qs.stringify({
    filters: {
      blogSlug: { $eqi: slug },
      publishedAt: { $notNull: true }
    },
    sort: ['createdAt:asc'],
    populate: {
      writings: {
        populate: ['author', 'categories']
      },
      videos: {
        populate: ['playlist']
      },
      responsas: {
        populate: ['categories']
      },
      threads: {
        filters: {
          publishedAt: { $notNull: true }
        },
        sort: ['createdAt:asc'],
        populate: {
          writings: {
            populate: ['author', 'categories']
          },
          videos: {
            populate: ['playlist']
          },
          responsas: {
            populate: ['categories']
          }
        },
        fields: ['id', 'documentId', 'slug', 'answer', 'answerer', 'createdAt', 'updatedAt', 'publishedAt', 'parentCommentSlug', 'responsaSlug', 'blogSlug']
      }
    }
  });
  const path = "/api/comments";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 0 } });
  
  return res.data || [];
}

export async function getResponsaComments(responsaId: number) {
  const query = qs.stringify({
    filters: {
      responsa: { id: { $eq: responsaId } },
      publishedAt: { $notNull: true }
    },
    sort: ['createdAt:asc'],
    populate: {
      writings: {
        populate: ['author', 'categories']
      }
    }
  });
  const path = "/api/comments";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 0 } });
  
  return res.data || [];
}

export async function getResponsaCommentsBySlug(responsaSlug: string) {
  const query = qs.stringify({
    filters: {
      responsaSlug: { $eqi: responsaSlug },
      publishedAt: { $notNull: true }
    },
    sort: ['createdAt:asc'],
    populate: {
      writings: {
        populate: ['author', 'categories']
      },
      videos: {
        populate: ['playlist']
      },
      responsas: {
        populate: ['categories']
      },
      threads: {
        filters: {
          publishedAt: { $notNull: true }
        },
        sort: ['createdAt:asc'],
        populate: {
          writings: {
            populate: ['author', 'categories']
          },
          videos: {
            populate: ['playlist']
          },
          responsas: {
            populate: ['categories']
          }
        },
        fields: ['id', 'documentId', 'slug', 'answer', 'answerer', 'createdAt', 'updatedAt', 'publishedAt', 'parentCommentSlug', 'responsaSlug', 'blogSlug']
      }
    }
  });
  const path = "/api/comments";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 0 } });
  
  return res.data || [];
}

// Writing queries
const allWritingsQuery = qs.stringify({
  populate: '*',
  sort: ['priority:asc', 'publishedAt:desc'],
  pagination: {
    pageSize: 100
  }
});

export async function getAllWritings(): Promise<Writing[]> {
  const path = "/api/writings";
  const url = new URL(path, BASE_URL);
  url.search = allWritingsQuery;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 * 30 } });
  
  return res.data || [];
}

export async function getWritingsPaginated(
  page: number = 1, 
  pageSize: number = 12,
  typeFilter?: 'book' | 'article' | 'all',
  searchTerm?: string,
  sortBy: 'popular' | 'priority' = 'priority'
): Promise<{ data: Writing[]; meta: { pagination: { page: number; pageSize: number; total: number; pageCount: number } } }> {
  // Determine sort order based on sortBy parameter
  let sort: string[];
  switch (sortBy) {
    case 'popular':
      sort = ['views:desc', 'publishedAt:desc'];
      break;
    case 'priority':
    default:
      sort = [
        'priority:asc', // Lower numbers = higher priority (1 is most prioritized)
        'type:desc', // 'book' comes before 'article' alphabetically when sorted descending
        'publishedAt:desc'
      ];
      break;
  }

  const query = qs.stringify({
    populate: '*',
    sort,
    pagination: {
      page,
      pageSize
    },
    filters: {
      ...(typeFilter && typeFilter !== 'all' ? { type: { $eq: typeFilter } } : {}),
      ...(searchTerm ? {
        $or: [
          { title: { $containsi: searchTerm } },
          { description: { $containsi: searchTerm } }
        ]
      } : {})
    }
  });
  const path = "/api/writings";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 * 30 } });
  
  // Now Strapi handles the sorting at the database level: books first, then articles
  return {
    data: res.data || [],
    meta: res.meta || { pagination: { page, pageSize, total: 0, pageCount: 0 } }
  };
}

/** Fetches all writings for sitemap (paginates beyond 100 limit) */
export async function getAllWritingsForSitemap(): Promise<Writing[]> {
  const pageSize = 100;
  let page = 1;
  let allWritings: Writing[] = [];
  let pageCount = 1;

  while (page <= pageCount) {
    const { data, meta } = await getWritingsPaginated(page, pageSize);
    allWritings = allWritings.concat(data || []);
    pageCount = meta?.pagination?.pageCount ?? 1;
    page++;
  }

  return allWritings;
}

export async function getWritingsByType(type: 'book' | 'article', page: number = 1, pageSize: number = 12): Promise<Writing[]> {
  const query = qs.stringify({
    filters: {
      type: {
        $eq: type
      }
    },
    populate: '*',
    sort: ['priority:asc', 'publishedAt:desc'],
    pagination: {
      page,
      pageSize
    }
  });
  const path = "/api/writings";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 * 30 } });
  
  return res.data || [];
}

export async function getWritingBySlug(slug: string): Promise<Writing | null> {
  const query = qs.stringify({
    filters: {
      slug: { $eqi: slug },
    },
    populate: {
      author: true,
      categories: true,
      blogs: true,
      responsas: true,
      image: true,
      pdfFile: true,
      linkToWriting: true,
    },
  });
  const path = "/api/writings";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 0 } }); // no cache - avoid stale 404s
  assertNoStrapiError(res, `getWritingBySlug(${slug})`);
  if (!Array.isArray(res.data) || res.data.length === 0) return null;

  return res.data[0];
}

// Term queries
export async function getAllTerms(page = 1, pageSize = 12, search = '') {
  const query = qs.stringify({
    populate: {
      author: true,
      categories: true
    },
    sort: ['createdAt:desc'],
    pagination: {
      page,
      pageSize
    },
    ...(search ? {
      filters: {
        title: {
          $containsi: search
        }
      }
    } : {})
  });
  
  const path = "/api/terms";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 } });
  
  return {
    data: res.data,
    meta: res.meta
  };
}

/** Fetches all terms for sitemap (paginates until complete) */
export async function getAllTermsForSitemap(): Promise<Term[]> {
  const pageSize = 100;
  let page = 1;
  let allTerms: Term[] = [];
  let pageCount = 1;

  while (page <= pageCount) {
    const { data, meta } = await getAllTerms(page, pageSize);
    allTerms = allTerms.concat(data || []);
    pageCount = meta?.pagination?.pageCount ?? 1;
    page++;
  }

  return allTerms;
}

export async function getTermsPaginated(page: number = 1, pageSize: number = 12): Promise<Term[]> {
  const query = qs.stringify({
    populate: {
      author: true,
      categories: true
    },
    sort: ['createdAt:desc'],
    pagination: {
      page,
      pageSize
    }
  });
  const path = "/api/terms";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 } });
  
  return res.data || [];
}

export async function getTermBySlug(slug: string): Promise<Term | null> {
  const query = qs.stringify({
    filters: {
      slug: {
        $eqi: slug,
      },
    },
    populate: {
      author: true,
      categories: true
    }
  });
  
  const path = "/api/terms";
  const url = new URL(path, BASE_URL);
  url.search = query;
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 0 } }); // no cache - avoid stale 404s
  assertNoStrapiError(res, `getTermBySlug(${slug})`);
  if (!Array.isArray(res.data) || res.data.length === 0) return null;

  return res.data[0];
}

export async function getEmailIssueCategories() {
  const path = "/api/email-issue-categories";
  const url = new URL(path, BASE_URL);
  
  url.search = qs.stringify({
    filters: {
      isActive: true
    },
    sort: 'order:asc'
  });
  
  const res = await fetchAPI(url.href, { method: "GET", next: { revalidate: 60 * 60 * 24 } });
  
  return res;
}

