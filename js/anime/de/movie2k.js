const mangayomiSources = [
  {
    name: "Movie2k",
    id: 5829473106,
    lang: "de",
    baseUrl: "https://movie2k.cx",
    itemType: 1,
    typeSource: "single",
    apiUrl: "",
    hasCloudflare: false,
    iconUrl:
      "https://www.google.com/s2/favicons?sz=256&domain=https://movie2k.cx",
    isManga: false,
    isNsfw: false,
    version: "0.1.0",
    appMinVerReq: "",
    dateFormat: "",
    dateFormatLocale: "",
    pkgName: "",
    pkgPath: "",
    notes: "",
  },
];

class DefaultExtension extends MProvider {
  constructor() {
    super();
    this.base = "https://movie2k.cx";
    this.client = new Client();
  }

  get supportsLatest() {
    return true;
  }

  getHeaders(url) {
    return {
      "User-Agent":
        "Mozilla/5.0 (Linux; Android 13; 22081212UG Build/TKQ1.220829.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/114.0.5735.131 Mobile Safari/537.36",
      Referer: this.base + "/",
      "Accept-Language": "de-DE,de;q=0.9,en;q=0.8",
    };
  }

  fix(url) {
    const value = String(url || "").trim();
    if (!value) return "";
    if (/^https?:\/\//i.test(value)) return value;
    if (value.indexOf("//") === 0) return "https:" + value;
    return this.base + (value.charAt(0) === "/" ? value : "/" + value);
  }

  txt(el) {
    if (!el) return "";
    return String(el.text || "")
      .replace(/\s+/g, " ")
      .trim();
  }

  cleanTitle(value) {
    return String(value || "")
      .replace(/^\s*\[SERIE\]\s*/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  cleanDetailTitle(value) {
    return String(value || "")
      .replace(/\s*Qualität\s*:.*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  hostOf(url) {
    const match = String(url || "").match(/^https?:\/\/([^\/]+)/i);
    return match ? match[1].toLowerCase() : "";
  }

  isSeriesUrl(url) {
    const value = String(url || "");
    return (
      /[?&]type=(?:series|tv)(?:&|$)/i.test(value) ||
      /[?&]season=/i.test(value)
    );
  }

  baseStreamUrl(url) {
    const fixed = this.fix(url);
    return fixed.split("#")[0].split("?")[0];
  }

  canonicalDetailUrl(url) {
    const base = this.baseStreamUrl(url);
    if (!base) return "";
    return this.isSeriesUrl(url) ? base + "?type=series" : base;
  }

  queryParam(url, name) {
    const value = String(url || "");
    const pattern = new RegExp("[?&]" + name + "=([^&#]+)", "i");
    const match = value.match(pattern);
    return match ? match[1] : "";
  }

  hasNextPage(doc) {
    const links = doc.select("a");
    for (const link of links) {
      const text = this.txt(link).toLowerCase();
      if (
        text.indexOf("nächste") !== -1 ||
        text.indexOf("nächster") !== -1 ||
        text === "next" ||
        text === "next »"
      ) {
        return true;
      }
    }
    return false;
  }

  parseItems(doc) {
    const list = [];
    const seen = {};
    const tables = doc.select("#maincontent table");
    for (const table of tables) {
      const anchor = table.selectFirst("h2 a[href*='/stream/']");
      const href = anchor.getHref;
      if (!href) continue;
      const link = this.fix(href);
      if (!link || seen[link]) continue;
      const name = this.cleanTitle(this.txt(anchor));
      if (!name) continue;
      const image = table.selectFirst("img[src*='image.tmdb.org']");
      let cover = image.getDataSrc || image.getSrc;
      if (!cover) {
        const fallback = table.selectFirst("img");
        cover = fallback.getDataSrc || fallback.getSrc;
      }
      seen[link] = true;
      list.push({
        name: name,
        link: link,
        imageUrl: cover ? this.fix(cover) : "",
      });
    }
    return list;
  }

  mergePaged(results) {
    const list = [];
    const seen = {};
    let hasNextPage = false;
    for (const result of results) {
      if (!result) continue;
      if (result.hasNextPage) hasNextPage = true;
      const items = Array.isArray(result.list) ? result.list : [];
      for (const item of items) {
        if (!item || !item.link || seen[item.link]) continue;
        seen[item.link] = true;
        list.push(item);
      }
    }
    return { list: list, hasNextPage: hasNextPage };
  }

  async fetchListing(path, sortBy, order, page) {
    const params = [];
    if (page > 1) params.push("page=" + page);
    if (sortBy) params.push("sort_by=" + sortBy);
    if (order) params.push("order=" + order);
    const url =
      this.base + path + (params.length ? "?" + params.join("&") : "");
    const res = await this.client.get(url, this.getHeaders(url));
    if (res.statusCode && res.statusCode >= 400) {
      return { list: [], hasNextPage: false };
    }
    const doc = new Document(res.body);
    return { list: this.parseItems(doc), hasNextPage: this.hasNextPage(doc) };
  }

  async getPopular(page) {
    const current = parseInt(page, 10) || 1;
    const results = await Promise.all([
      this.fetchListing("/movies", "voteAverage", "desc", current),
      this.fetchListing("/tv/all", "voteAverage", "desc", current),
    ]);
    return this.mergePaged(results);
  }

  async getLatestUpdates(page) {
    const current = parseInt(page, 10) || 1;
    const results = await Promise.all([
      this.fetchListing("/movies", "createdAt", "desc", current),
      this.fetchListing("/tv/all", "createdAt", "desc", current),
    ]);
    return this.mergePaged(results);
  }

  async search(query, page, filters) {
    const term = String(query || "").trim();
    const current = parseInt(page, 10) || 1;
    if (!term || current > 1) {
      return { list: [], hasNextPage: false };
    }
    const url = this.base + "/search?q=" + encodeURIComponent(term);
    const res = await this.client.get(url, this.getHeaders(url));
    if (res.statusCode && res.statusCode >= 400) {
      return { list: [], hasNextPage: false };
    }
    const doc = new Document(res.body);
    return { list: this.parseItems(doc), hasNextPage: false };
  }

  parseGenres(doc) {
    const genres = [];
    const seen = {};
    const anchors = doc.select("#maincontent a");
    for (const anchor of anchors) {
      const href = anchor.getHref;
      if (!/^\/(?:movies|tv\/genres)\//i.test(href)) continue;
      const genre = this.txt(anchor);
      if (!genre || seen[genre]) continue;
      seen[genre] = true;
      genres.push(genre);
    }
    return genres;
  }

  episodeTitle(option) {
    const dataName = this.txt(option.attr("data-name"));
    if (dataName) return dataName;
    const text = this.txt(option);
    return text
      .replace(/^E\d+\s*:?\s*/i, "")
      .replace(/^Episode\s*\d+\s*:?\s*/i, "")
      .trim();
  }

  episodeLabel(season, episode, title) {
    const prefix = "S" + season + "E" + episode;
    return title ? prefix + ": " + title : prefix;
  }

  async getDetail(url) {
    const link = this.fix(url);
    const res = await this.client.get(link, this.getHeaders(link));
    const doc = new Document(res.body);
    const titleEl = doc.selectFirst("#maincontent h1");
    let name = this.cleanDetailTitle(this.txt(titleEl));
    if (!name) {
      const ogTitle = doc.selectFirst('meta[property="og:title"]');
      name = this.cleanTitle(ogTitle.attr("content"));
    }
    if (!name) name = this.cleanTitle(doc.selectFirst("title").text());
    const coverEl = doc.selectFirst('meta[property="og:image"]');
    const cover = this.fix(coverEl.attr("content"));
    const descEl = doc.selectFirst("#maincontent .beschreibung");
    let description = this.txt(descEl);
    if (!description) {
      const meta = doc.selectFirst('meta[name="description"]');
      description = this.txt({ text: meta.attr("content") });
    }
    const genres = this.parseGenres(doc);
    const chapters = [];
    let seasonOptions = doc.select("#season-select option");
    if (!seasonOptions.length) {
      seasonOptions = doc.select("#mobile-season-select option");
    }
    const isSeries = this.isSeriesUrl(url) || seasonOptions.length > 0;
    if (isSeries) {
      const base = this.baseStreamUrl(url);
      const seasons = [];
      const seenSeasons = {};
      for (const option of seasonOptions) {
        const value = option.attr("value");
        if (!value || seenSeasons[value]) continue;
        seenSeasons[value] = true;
        seasons.push(value);
      }
      if (!seasons.length) seasons.push("1");
      for (const season of seasons) {
        const seasonUrl =
          base + "?type=series&season=" + encodeURIComponent(season);
        const seasonRes = await this.client.get(
          seasonUrl,
          this.getHeaders(seasonUrl),
        );
        const seasonDoc = new Document(seasonRes.body);
        let episodeOptions = seasonDoc.select("#episode-select option");
        if (!episodeOptions.length) {
          episodeOptions = seasonDoc.select("#mobile-episode-select option");
        }
        let index = 0;
        for (const option of episodeOptions) {
          const token = option.attr("value");
          index += 1;
          if (!token) continue;
          const text = this.txt(option);
          const match =
            text.match(/^E(\d+)/i) || text.match(/^Episode\s*(\d+)/i);
          const episode = match ? parseInt(match[1], 10) : index;
          const seasonNumber = parseInt(season, 10) || 1;
          const title = this.episodeTitle(option);
          chapters.push({
            name: this.episodeLabel(seasonNumber, episode, title),
            url:
              base +
              "?type=series&season=" +
              encodeURIComponent(season) +
              "&episode=" +
              encodeURIComponent(String(episode)),
            number: episode,
            season: seasonNumber,
          });
        }
      }
    }
    if (!chapters.length) {
      chapters.push({
        name: name || "Film",
        url: this.canonicalDetailUrl(url),
      });
    }
    chapters.reverse();
    return {
      name: name,
      link: this.canonicalDetailUrl(url),
      imageUrl: cover,
      description: description,
      genre: genres,
      status: 0,
      chapters: chapters,
    };
  }

  mirrorFromAnchor(anchor) {
    const onclick = anchor.attr("onclick") || "";
    const match = onclick.match(/loadMirror\(['"]([^'"]+)['"]\)/);
    if (match) return match[1];
    const href = anchor.getHref;
    if (/^https?:\/\//i.test(href)) return href;
    return "";
  }

  normalizeMirrorUrl(raw) {
    let value = this.fix(raw);
    if (!value) return "";
    const host = this.hostOf(value).replace(/^www\./, "");
    if (host === "voe.sx" || host.indexOf("voe.") === 0) {
      if (!/\/e\//i.test(value)) {
        value = value.replace(
          /^(https?:\/\/[^\/]+\/)([a-z0-9-]+)/i,
          "$1e/$2",
        );
      }
    }
    if (
      host.indexOf("dood") !== -1 ||
      host.indexOf("ds2play") !== -1 ||
      host.indexOf("dooodster") !== -1 ||
      host.indexOf("playmogo") !== -1
    ) {
      value = value.replace(/\/d\//i, "/e/");
    }
    return value;
  }

  relabel(videos, server) {
    const list = Array.isArray(videos) ? videos : [];
    const out = [];
    for (const video of list) {
      if (!video || !video.url) continue;
      let quality = String(video.quality || video.label || "").trim();
      if (!quality) quality = server;
      const url = video.originalUrl || video.url;
      out.push({
        url: url,
        quality: quality,
        originalUrl: url,
        headers: video.headers || {},
        subtitles: video.subtitles || [],
        audios: video.audios || [],
      });
    }
    return out;
  }

  async extractMirror(embed) {
    const host = this.hostOf(embed).replace(/^www\./, "");
    try {
      if (host === "voe.sx" || host.indexOf("voe.") === 0) {
        return this.relabel(await voeExtractor(embed, "VOE "), "VOE");
      }
      if (
        host.indexOf("dood") !== -1 ||
        host.indexOf("ds2play") !== -1 ||
        host.indexOf("dooodster") !== -1 ||
        host.indexOf("playmogo") !== -1
      ) {
        return this.relabel(
          await doodExtractor(embed, "Doodstream"),
          "Doodstream",
        );
      }
      if (host.indexOf("streamwish") !== -1 || host.indexOf("wish") !== -1) {
        return this.relabel(
          await streamWishExtractor(embed, "StreamWish "),
          "StreamWish",
        );
      }
      if (host.indexOf("filemoon") !== -1 || host.indexOf("byse") !== -1) {
        return this.relabel(
          await filemoonExtractor(embed, "Filemoon ", ""),
          "Filemoon",
        );
      }
      if (
        host.indexOf("streamtape") !== -1 ||
        host.indexOf("tapecontent") !== -1
      ) {
        return this.relabel(
          await streamTapeExtractor(embed, "StreamTape"),
          "StreamTape",
        );
      }
      if (host.indexOf("mp4upload") !== -1) {
        return this.relabel(
          await mp4UploadExtractor(embed, {}, "Mp4Upload ", ""),
          "Mp4Upload",
        );
      }
      if (host.indexOf("vidbom") !== -1 || host.indexOf("vadbom") !== -1) {
        return this.relabel(await vidBomExtractor(embed), "VidBom");
      }
      if (host.indexOf("sibnet") !== -1) {
        return this.relabel(await sibnetExtractor(embed, "Sibnet "), "Sibnet");
      }
      if (host.indexOf("ok.ru") !== -1 || host.indexOf("okru") !== -1) {
        return this.relabel(await okruExtractor(embed), "Okru");
      }
      if (host.indexOf("sendvid") !== -1) {
        return this.relabel(
          await sendVidExtractor(embed, {}, "SendVid "),
          "SendVid",
        );
      }
      if (host.indexOf("streamlare") !== -1) {
        return this.relabel(
          await streamlareExtractor(embed, "StreamLare ", ""),
          "StreamLare",
        );
      }
      if (host.indexOf("yourupload") !== -1) {
        return this.relabel(
          await yourUploadExtractor(embed, {}, "YourUpload", "YourUpload "),
          "YourUpload",
        );
      }
    } catch (e) {
      return [];
    }
    return [];
  }

  async getVideoList(url) {
    const link = this.fix(url);
    const res = await this.client.get(link, this.getHeaders(link));
    const doc = new Document(res.body);
    const mirrors = [];
    const seenMirrors = {};
    const addMirror = (raw) => {
      const value = this.normalizeMirrorUrl(raw);
      if (!value || seenMirrors[value]) return;
      seenMirrors[value] = true;
      mirrors.push(value);
    };
    if (this.isSeriesUrl(url)) {
      const season = this.queryParam(url, "season") || "1";
      const episode = parseInt(this.queryParam(url, "episode") || "1", 10);
      let token = "";
      let episodeOptions = doc.select("#episode-select option");
      if (!episodeOptions.length) {
        episodeOptions = doc.select("#mobile-episode-select option");
      }
      for (const option of episodeOptions) {
        const value = option.attr("value");
        if (!value) continue;
        const text = this.txt(option);
        const match =
          text.match(/^E(\d+)/i) || text.match(/^Episode\s*(\d+)/i);
        if (match && parseInt(match[1], 10) === episode) {
          token = value;
          break;
        }
      }
      if (token) {
        const tables = doc.select("table[data-episode-id]");
        for (const table of tables) {
          if (table.attr("data-episode-id") !== token) continue;
          const anchors = table.select("a[data-mirror='true']");
          for (const anchor of anchors) addMirror(this.mirrorFromAnchor(anchor));
        }
      }
      if (!mirrors.length) {
        let options = doc.select("#season-select option");
        if (options.length > 1 && season) {
          const seasonDocUrl =
            this.baseStreamUrl(url) +
            "?type=series&season=" +
            encodeURIComponent(season) +
            "&episode=" +
            encodeURIComponent(String(episode));
          const seasonRes = await this.client.get(
            seasonDocUrl,
            this.getHeaders(seasonDocUrl),
          );
          const seasonDoc = new Document(seasonRes.body);
          let seasonOptions = seasonDoc.select("#episode-select option");
          if (!seasonOptions.length) {
            seasonOptions = seasonDoc.select("#mobile-episode-select option");
          }
          for (const option of seasonOptions) {
            const value = option.attr("value");
            if (!value) continue;
            const text = this.txt(option);
            const match =
              text.match(/^E(\d+)/i) || text.match(/^Episode\s*(\d+)/i);
            if (match && parseInt(match[1], 10) === episode) {
              token = value;
              break;
            }
          }
          if (token) {
            const seasonTables = seasonDoc.select("table[data-episode-id]");
            for (const table of seasonTables) {
              if (table.attr("data-episode-id") !== token) continue;
              const anchors = table.select("a[data-mirror='true']");
              for (const anchor of anchors) {
                addMirror(this.mirrorFromAnchor(anchor));
              }
            }
          }
        }
      }
    } else {
      const anchors = doc.select("#movie-quality-section a");
      for (const anchor of anchors) addMirror(this.mirrorFromAnchor(anchor));
      const options = doc.select(".mirror-selector option");
      for (const option of options) {
        const value = option.attr("value");
        if (/^https?:\/\//i.test(value)) addMirror(value);
      }
    }
    const videos = [];
    const seenVideos = {};
    for (const mirror of mirrors) {
      const extracted = await this.extractMirror(mirror);
      for (const video of extracted) {
        if (!video || !video.url) continue;
        const key = video.url + "|" + String(video.quality || "");
        if (seenVideos[key]) continue;
        seenVideos[key] = true;
        videos.push(video);
      }
    }
    return videos;
  }

  getFilterList() {
    return [];
  }

  getSourcePreferences() {
    return [];
  }

  async getPageList(url) {
    return [];
  }

  async getHtmlContent(name, url) {
    return "";
  }

  async cleanHtmlContent(html) {
    return html;
  }
}
