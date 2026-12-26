const mangayomiSources = [
  {
    name: "AnimeToast",
    id: 1938475620,
    lang: "de",
    baseUrl: "https://www.animetoast.cc",
    itemType: 1,
    typeSource: "single",
    apiUrl: "",
    hasCloudflare: false,
    iconUrl:
      "https://www.animetoast.cc/wp-content/uploads/2018/03/toastfavi-300x300.png",
    isManga: false,
    isNsfw: false,
    version: "0.1.1",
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
    this.base = "https://www.animetoast.cc";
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
    if (!url) return "";
    if (/^https?:\/\//i.test(url)) return url;
    if (url.indexOf("//") === 0) return "https:" + url;
    if (url.charAt(0) === "/") return this.base + url;
    return this.base + "/" + url;
  }

  txt(el) {
    if (!el) return "";
    return String(el.text || "")
      .replace(/\s+/g, " ")
      .trim();
  }

  cleanTitle(value) {
    const raw = typeof value === "string" ? value : this.txt(value);
    return raw
      .replace(/\s*-\s*Anime auf Deutsch\s*-\s*AnimeToast\s*$/i, "")
      .trim();
  }

  hostOf(url) {
    const match = String(url || "").match(/^https?:\/\/([^\/]+)/i);
    return match ? match[1].toLowerCase() : "";
  }

  isInternal(url) {
    const host = this.hostOf(url);
    return host === "www.animetoast.cc" || host === "animetoast.cc";
  }

  linkNumber(url) {
    const match = String(url || "").match(/[?&]link=(\d+)/);
    return match ? parseInt(match[1], 10) : null;
  }

  async mapLimit(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const index = next++;
        try {
          out[index] = await fn(items[index]);
        } catch (e) {
          out[index] = [];
        }
      }
    };
    const workers = [];
    for (let i = 0; i < Math.min(limit, items.length); i++) {
      workers.push(worker());
    }
    await Promise.all(workers);
    return out;
  }

  isDetailLink(link) {
    if (!this.isInternal(link)) return false;
    if (
      /\/(?:category|tag|author|page|wp-|a-z-index|dmca|feed|general-terms|contact|about|wochenplan|latest-uploads|animekalender|impressum|datenschutz)\b/i.test(
        link,
      )
    ) {
      return false;
    }
    if (/\/season-(?:winter|fruehling|sommer|herbst)-\d{4}\/?$/i.test(link)) {
      return false;
    }
    if (/\/\d+(?:-\d+)?\/?$/.test(link)) return false;
    return true;
  }

  parseListing(html) {
    const doc = new Document(html);
    const list = [];
    const seen = {};
    doc.select(".video-item.post, .blog-item").forEach((item) => {
      let anchor = item.selectFirst(".item-head h3 a");
      if (!anchor.getHref) anchor = item.selectFirst("h3 a");
      if (!anchor.getHref) anchor = item.selectFirst("a[href]");
      const href = anchor.getHref;
      if (!href) return;
      const link = this.fix(href);
      if (seen[link]) return;
      if (!this.isDetailLink(link)) return;
      const name = this.cleanTitle(anchor);
      if (!name) return;
      seen[link] = true;
      let image = item.selectFirst(".item-thumbnail img");
      if (!image.getSrc && !image.getDataSrc) {
        image = item.selectFirst("img");
      }
      list.push({
        name: name,
        link: link,
        imageUrl: this.fix(image.getDataSrc || image.getSrc),
      });
    });
    const next = doc.selectFirst('link[rel="next"]').getHref;
    return { list: list, hasNextPage: !!next };
  }

  mergeListings(results) {
    const list = [];
    const seen = {};
    let hasNextPage = false;
    results.forEach((result) => {
      if (!result) return;
      if (result.hasNextPage) hasNextPage = true;
      (Array.isArray(result.list) ? result.list : []).forEach((item) => {
        if (!item || !item.link || seen[item.link]) return;
        seen[item.link] = true;
        list.push(item);
      });
    });
    return { list: list, hasNextPage: hasNextPage };
  }

  async getCategory(category, page) {
    const url =
      page > 1
        ? this.base + "/category/" + category + "/page/" + page + "/"
        : this.base + "/category/" + category + "/";
    try {
      const res = await this.client.get(url, this.getHeaders(url));
      if (res.statusCode && res.statusCode >= 400) {
        return { list: [], hasNextPage: false };
      }
      return this.parseListing(res.body);
    } catch (e) {
      return { list: [], hasNextPage: false };
    }
  }

  async getPopular(page) {
    const results = await this.mapLimit(
      ["ger-dub", "ger-sub"],
      2,
      async (category) => await this.getCategory(category, page),
    );
    return this.mergeListings(results);
  }

  async getLatestUpdates(page) {
    const results = await this.mapLimit(
      ["dub-update", "ger-sub"],
      2,
      async (category) => await this.getCategory(category, page),
    );
    return this.mergeListings(results);
  }

  async search(query, page, filters) {
    const term = String(query || "").trim();
    if (!term) return { list: [], hasNextPage: false };
    const slug = encodeURIComponent(term).replace(/%20/g, "+");
    const url =
      page > 1
        ? this.base + "/search/" + slug + "/page/" + page + "/"
        : this.base + "/?s=" + encodeURIComponent(term);
    const res = await this.client.get(url, this.getHeaders(url));
    if (res.statusCode && res.statusCode >= 400) {
      return { list: [], hasNextPage: false };
    }
    return this.parseListing(res.body);
  }

  parseTabs(doc) {
    const tabs = {};
    doc.select(".nav-tabs li a").forEach((anchor) => {
      const href = anchor.getHref;
      if (!href || href.charAt(0) !== "#") return;
      tabs[href.slice(1)] = this.txt(anchor) || "Server";
    });
    return tabs;
  }

  groupLinks(doc, tabs) {
    const groups = [];
    const byLabel = {};
    doc.select(".tab-content .tab-pane").forEach((pane) => {
      const server = tabs[pane.attr("id")] || "Server";
      pane.select("a[href*='?link=']").forEach((anchor) => {
        const href = anchor.getHref;
        if (!href) return;
        const label = this.txt(anchor) || "Episode";
        const key = label.toLowerCase();
        let group = byLabel[key];
        if (!group) {
          group = { label: label, links: [] };
          byLabel[key] = group;
          groups.push(group);
        }
        group.links.push({ url: this.fix(href), server: server });
      });
    });
    return groups;
  }

  parsePlayerConfig(doc) {
    const player = doc.selectFirst(".simple-iframe-player");
    const title = player.attr("data-title");
    if (!title) return null;
    let nonce = "";
    doc.select("script").forEach((script) => {
      if (nonce) return;
      const text = String(script.text || "");
      const match = text.match(
        /iframe_loader\s*=\s*\{[\s\S]*?"nonce"\s*:\s*"([^"]+)"/,
      );
      if (match) nonce = match[1];
    });
    const servers = [];
    player.select(".server-select option").forEach((option) => {
      const value = option.attr("value");
      if (value && servers.indexOf(value) === -1) servers.push(value);
    });
    if (!nonce || !servers.length) return null;
    return { title: title, nonce: nonce, servers: servers };
  }

  async fetchEpisodeData(config, server, episode) {
    const headers = this.getHeaders(this.base + "/");
    headers["Content-Type"] =
      "application/x-www-form-urlencoded; charset=UTF-8";
    headers["X-Requested-With"] = "XMLHttpRequest";
    let body =
      "action=get_episode_data&title=" +
      encodeURIComponent(config.title) +
      "&server=" +
      encodeURIComponent(server) +
      "&nonce=" +
      encodeURIComponent(config.nonce);
    if (episode !== null && episode !== undefined) {
      body += "&episode=" + encodeURIComponent(episode);
    }
    try {
      const res = await this.client.post(
        this.base + "/wp-admin/admin-ajax.php",
        headers,
        body,
      );
      return JSON.parse(res.body);
    } catch (e) {
      return null;
    }
  }

  serverLabel(url) {
    const host = this.hostOf(url);
    if (host.indexOf("voe") !== -1) return "Voe";
    if (host.indexOf("filemoon") !== -1 || host.indexOf("byse") !== -1)
      return "FMoon";
    if (host.indexOf("vidmoly") !== -1) return "VidM";
    if (host.indexOf("mp4upload") !== -1) return "Mp4Upload";
    if (
      host.indexOf("dood") !== -1 ||
      host.indexOf("dooodster") !== -1 ||
      host.indexOf("playmogo") !== -1
    )
      return "DoodStream";
    if (host.indexOf("waaw") !== -1 || host.indexOf("playn") !== -1)
      return "PlayN";
    if (host.indexOf("vivo") !== -1) return "Vivo";
    if (host.indexOf("nxload") !== -1 || host.indexOf("atshrink") !== -1)
      return "Nxload";
    if (host.indexOf("listeamed") !== -1) return "ToastP";
    return host || "Server";
  }

  parseLanguage(doc) {
    const text = this.txt(doc.selectFirst(".item-tax-list"));
    if (/Ger\s*Dub/i.test(text)) return "Ger Dub";
    if (/Ger\s*Sub/i.test(text)) return "Ger Sub";
    return "";
  }

  parseDescription(doc) {
    const parts = [];
    const paragraphs = doc.select(".item-content > p");
    for (let i = 0; i < paragraphs.length; i++) {
      const text = this.txt(paragraphs[i]);
      if (!text) continue;
      if (/^(Genre|Season Start|Kategorie|Tags|Category)\s*:/i.test(text))
        break;
      parts.push(text);
    }
    return parts.join("\n\n");
  }

  parseGenres(doc) {
    const genres = [];
    const seen = {};
    const add = (value) => {
      const genre = String(value || "")
        .replace(/\s+/g, " ")
        .trim();
      if (!genre || seen[genre]) return;
      seen[genre] = true;
      genres.push(genre);
    };
    doc.select(".item-tax-list a").forEach((anchor) => {
      const href = anchor.getHref;
      if (!href || href.indexOf("/tag/") === -1) return;
      add(this.txt(anchor));
    });
    if (!genres.length) {
      const paragraphs = doc.select(".item-content > p");
      for (let i = 0; i < paragraphs.length; i++) {
        const text = this.txt(paragraphs[i]);
        const match = text.match(/^Genre\s*:\s*(.+)$/i);
        if (!match) continue;
        match[1].split(",").forEach(add);
        break;
      }
    }
    return genres;
  }

  async getDetail(url) {
    const link = this.fix(url);
    const res = await this.client.get(link, this.getHeaders(link));
    const doc = new Document(res.body);
    const title = doc.selectFirst("h1");
    const cover = doc.selectFirst('meta[property="og:image"]');
    const tabs = this.parseTabs(doc);
    const groups = this.groupLinks(doc, tabs);
    let chapters = groups
      .map((group) => ({
        name: group.label,
        url: group.links[0].url,
      }))
      .reverse();
    if (!chapters.length) {
      const config = this.parsePlayerConfig(doc);
      if (config) {
        const numbers = {};
        const results = await this.mapLimit(
          config.servers,
          3,
          async (server) => {
            const data = await this.fetchEpisodeData(config, server, null);
            return data && data.success && data.data && data.data.episodes
              ? data.data.episodes
              : [];
          },
        );
        results.forEach((items) => {
          (Array.isArray(items) ? items : []).forEach((episode) => {
            const number = parseInt(episode.number, 10);
            if (!number || numbers[number]) return;
            numbers[number] = true;
          });
        });
        const sorted = Object.keys(numbers)
          .map((value) => parseInt(value, 10))
          .sort((a, b) => b - a);
        chapters = sorted.map((number) => ({
          name: "Ep. " + number,
          url: link + (link.indexOf("?") === -1 ? "?" : "&") + "ep=" + number,
        }));
      }
    }
    let name = this.cleanTitle(title);
    if (!name)
      name = this.cleanTitle(
        doc.selectFirst('meta[property="og:title"]').attr("content"),
      );
    if (!name) name = this.cleanTitle(doc.selectFirst("title"));
    const language = this.parseLanguage(doc);
    if (language && !/\bGer\s+(?:Dub|Sub)\b/i.test(name)) {
      name = name + " (" + language + ")";
    }
    let description = this.parseDescription(doc);
    if (!description) {
      description = String(
        doc.selectFirst('meta[name="description"]').attr("content") || "",
      ).trim();
    }
    return {
      name: name,
      imageUrl: this.fix(cover.attr("content")),
      description: description,
      genre: this.parseGenres(doc),
      status: 0,
      chapters: chapters,
    };
  }

  async resolveEmbed(url, depth) {
    const level = depth || 0;
    if (level > 3) return "";
    const res = await this.client.get(url, this.getHeaders(url));
    const doc = new Document(res.body);
    let embed = "";
    const iframe = doc.selectFirst("#player-embed iframe");
    if (iframe.getSrc) embed = iframe.getSrc;
    if (!embed) {
      const anchor = doc.selectFirst("#player-embed a");
      if (anchor.getHref) embed = anchor.getHref;
    }
    if (!embed) {
      const video = doc.selectFirst("#player-embed video");
      if (video.getSrc) embed = video.getSrc;
      if (!embed) embed = video.attr("src");
    }
    if (!embed) return "";
    const fixed = this.fix(embed);
    if (this.isInternal(fixed)) return this.resolveEmbed(fixed, level + 1);
    return fixed;
  }

  randomString(length) {
    const chars =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    let out = "";
    for (let i = 0; i < length; i++) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  video(url, quality, headers) {
    return {
      url: url,
      quality: quality,
      originalUrl: url,
      headers: headers || {},
    };
  }

  relabel(videos, server) {
    return (Array.isArray(videos) ? videos : [])
      .filter((video) => video && video.url)
      .map((video) => {
        const match = String(video.quality || "").match(/(\d{3,4}p)/);
        const quality = match ? server + " " + match[1] : server;
        const url = video.url;
        return {
          url: url,
          quality: quality,
          originalUrl: video.originalUrl || url,
          headers: video.headers || {},
          subtitles: video.subtitles || [],
          audios: video.audios || [],
        };
      });
  }

  async extractVoe(embed, server) {
    try {
      return this.relabel(await voeExtractor(embed, server + " "), server);
    } catch (e) {
      return [];
    }
  }

  b64urlToBytes(value) {
    const chars =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const clean = String(value || "")
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .replace(/=+$/, "");
    const bytes = [];
    let buffer = 0;
    let bits = 0;
    for (let i = 0; i < clean.length; i++) {
      const index = chars.indexOf(clean.charAt(i));
      if (index === -1) continue;
      buffer = (buffer << 6) | index;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((buffer >> bits) & 0xff);
      }
    }
    return bytes;
  }

  bytesToHex(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
      const value = bytes[i].toString(16);
      out += value.length === 1 ? "0" + value : value;
    }
    return out;
  }

  b64urlToBase64(value) {
    let out = String(value || "")
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    while (out.length % 4) out += "=";
    return out;
  }

  async extractByse(embed, server) {
    try {
      if (typeof decryptAESGCM !== "function") return [];
      const host = this.hostOf(embed);
      const path = String(embed || "")
        .split("?")[0]
        .replace(/\/+$/, "");
      const code = path.substring(path.lastIndexOf("/") + 1);
      if (!host || !code) return [];
      const headers = this.getHeaders(embed);
      headers["X-Embed-Origin"] = "www.animetoast.cc";
      headers["X-Embed-Referer"] = this.base + "/";
      headers["X-Embed-Parent"] = embed;
      headers.Referer = embed;
      const res = await this.client.get(
        "https://" + host + "/api/videos/" + encodeURIComponent(code) + "/",
        headers,
      );
      let data = null;
      try {
        data = JSON.parse(res.body);
      } catch (e) {
        return [];
      }
      const playback = data && data.playback ? data.playback : null;
      if (!playback || !playback.payload || !playback.iv) return [];
      const parts = Array.isArray(playback.key_parts) ? playback.key_parts : [];
      const version = parseInt(playback.version, 10);
      let selected = parts;
      if (version >= 1 && version <= 20) {
        const first = parts[version - 1];
        const second = parts[31 - version - 1];
        if (first && second) selected = [first, second];
      }
      const keyBytes = [];
      selected.forEach((part) => {
        this.b64urlToBytes(part).forEach((byte) => keyBytes.push(byte));
      });
      const keyHex = this.bytesToHex(keyBytes);
      const ivHex = this.bytesToHex(this.b64urlToBytes(playback.iv));
      const payload = this.b64urlToBase64(playback.payload);
      const plain = decryptAESGCM(payload, keyHex, ivHex, "");
      let config = null;
      try {
        config = JSON.parse(plain);
      } catch (e) {
        return [];
      }
      const tracks = Array.isArray(config.tracks) ? config.tracks : [];
      const subtitles = tracks
        .filter((track) => track && track.url)
        .map((track) => ({
          file: track.url,
          label: track.label || "Subtitle",
        }));
      const sources = Array.isArray(config.sources) ? config.sources : [];
      return sources
        .filter((source) => source && source.url)
        .map((source) => ({
          url: source.url,
          quality:
            server +
            " " +
            String(source.label || source.quality || "HLS").trim(),
          originalUrl: source.url,
          headers: {
            Referer: embed,
            Origin: "https://" + host,
          },
          subtitles: subtitles,
        }));
    } catch (e) {
      return [];
    }
  }

  async extractFileMoon(embed, server) {
    const byse = await this.extractByse(embed, server);
    if (byse.length) return byse;
    try {
      const videos = await filemoonExtractor(embed, server + " ", "");
      if (Array.isArray(videos) && videos.length) {
        return this.relabel(videos, server);
      }
    } catch (e) {}
    return this.genericExtract(embed, server);
  }

  async extractVidMoly(embed, server) {
    try {
      const res = await this.client.get(embed, this.getHeaders(embed));
      const match = res.body.match(
        /sources\s*:\s*\[\s*\{\s*file\s*:\s*["']([^"']+)["']/,
      );
      if (!match) return [];
      return [this.video(match[1], server, { Referer: embed })];
    } catch (e) {
      return [];
    }
  }

  async extractMp4Upload(embed, server) {
    try {
      const headers = this.getHeaders(embed);
      headers.Referer = "https://www.mp4upload.com/";
      const res = await this.client.get(embed, headers);
      const match =
        res.body.match(/<video[^>]+src=["']([^"']+)["']/i) ||
        res.body.match(/player\.src\s*\(\s*\{[^}]*src\s*:\s*["']([^"']+)["']/i);
      if (!match) return [];
      return [this.video(match[1], server, headers)];
    } catch (e) {
      return [];
    }
  }

  async extractPlayN(embed, server) {
    try {
      const res = await this.client.get(embed, this.getHeaders(embed));
      const body = res.body
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      const matches =
        body.match(/https?:\/\/[^"'\s<>]+\.(?:m3u8|mp4)[^"'\s<>]*/gi) || [];
      const url = matches.find(
        (item) => !/apple\.com|bipbop|example|sample/i.test(item),
      );
      if (!url) return [];
      return [this.video(url, server, { Referer: "https://waaw.ac/" })];
    } catch (e) {
      return [];
    }
  }

  async extractDood(embed, server) {
    try {
      const videos = await doodExtractor(embed, server + " ");
      if (Array.isArray(videos) && videos.length) {
        return videos
          .filter((video) => video)
          .map((video) => {
            const direct =
              video.originalUrl && video.originalUrl !== video.url
                ? video.originalUrl
                : video.url;
            if (!direct) return null;
            return {
              url: direct,
              quality: server,
              originalUrl: direct,
              headers: video.headers || { Referer: embed },
            };
          })
          .filter((video) => video && video.url);
      }
    } catch (e) {}
    try {
      const res = await this.client.get(embed, this.getHeaders(embed));
      const finalUrl = res.request && res.request.url ? res.request.url : embed;
      const body = res.body;
      const marker = "'/pass_md5/";
      if (body.indexOf(marker) === -1) return [];
      const md5 = body.substring(body.indexOf(marker) + 1).split("'")[0];
      const token = md5.substring(md5.lastIndexOf("/") + 1);
      const host = this.hostOf(finalUrl);
      const headers = this.getHeaders(finalUrl);
      headers.Referer = finalUrl;
      const pass = await this.client.get("https://" + host + md5, headers);
      const base = String(pass.body || "").trim();
      if (!base) return [];
      const videoUrl =
        base +
        this.randomString(10) +
        "?token=" +
        token +
        "&expiry=" +
        Date.now();
      return [
        this.video(videoUrl, server, {
          Referer: "https://" + host + "/",
        }),
      ];
    } catch (e) {
      return [];
    }
  }

  async genericExtract(embed, server) {
    try {
      const res = await this.client.get(embed, this.getHeaders(embed));
      const body = res.body;
      const doc = new Document(body);
      let url = "";
      const video = doc.selectFirst("video");
      if (video.getSrc) url = video.getSrc;
      if (!url) url = video.attr("src");
      if (!url) {
        const source = doc.selectFirst("source");
        if (source.getSrc) url = source.getSrc;
        if (!url) url = source.attr("src");
      }
      if (!url) {
        const match =
          body.match(
            /(?:file|source|src)\s*[:=]\s*["']([^"']+\.(?:m3u8|mp4)[^"']*)["']/i,
          ) || body.match(/https?:\/\/[^"'\s<>]+\.(?:m3u8|mp4)[^"'\s<>]*/i);
        if (match) url = match[1] || match[0];
      }
      if (!url) return [];
      url = this.fix(url);
      return [this.video(url, server, { Referer: embed })];
    } catch (e) {
      return [];
    }
  }

  async extractVideo(embed, server) {
    const host = this.hostOf(embed);
    if (host.indexOf("voe") !== -1) return this.extractVoe(embed, server);
    if (
      host.indexOf("dood") !== -1 ||
      host.indexOf("playmogo") !== -1 ||
      host.indexOf("dooodster") !== -1
    ) {
      return this.extractDood(embed, server);
    }
    if (host.indexOf("filemoon") !== -1 || host.indexOf("byse") !== -1) {
      return this.extractFileMoon(embed, server);
    }
    if (host.indexOf("vidmoly") !== -1) {
      return this.extractVidMoly(embed, server);
    }
    if (host.indexOf("mp4upload") !== -1) {
      return this.extractMp4Upload(embed, server);
    }
    if (host.indexOf("waaw") !== -1 || host.indexOf("playn") !== -1) {
      return this.extractPlayN(embed, server);
    }
    return this.genericExtract(embed, server);
  }

  async getVideoList(url) {
    const link = this.fix(url);
    const res = await this.client.get(link, this.getHeaders(link));
    const doc = new Document(res.body);
    const episodeMatch = link.match(/[?&]ep=(\d+)/);
    if (episodeMatch) {
      const config = this.parsePlayerConfig(doc);
      if (config) {
        const episode = episodeMatch[1];
        const results = await this.mapLimit(
          config.servers,
          3,
          async (server) => {
            const data = await this.fetchEpisodeData(config, server, episode);
            const embedUrl =
              data && data.success && data.data ? data.data.url : "";
            if (!embedUrl) return [];
            const fixed = this.fix(embedUrl);
            const embed = this.isInternal(fixed)
              ? await this.resolveEmbed(fixed, 0)
              : fixed;
            if (!embed) return [];
            const label = this.serverLabel(embed);
            return await this.extractVideo(embed, label);
          },
        );
        const videos = [];
        const seen = {};
        results.forEach((items) => {
          (Array.isArray(items) ? items : []).forEach((item) => {
            if (!item || !item.url || seen[item.url]) return;
            seen[item.url] = true;
            videos.push(item);
          });
        });
        return videos;
      }
    }
    const tabs = this.parseTabs(doc);
    const groups = this.groupLinks(doc, tabs);
    const target = this.linkNumber(link);
    let group = null;
    if (target !== null) {
      for (let i = 0; i < groups.length; i++) {
        const links = groups[i].links;
        for (let j = 0; j < links.length; j++) {
          if (this.linkNumber(links[j].url) === target) {
            group = groups[i];
            break;
          }
        }
        if (group) break;
      }
    }
    if (!group && groups.length) group = groups[0];
    if (!group) return [];
    const results = await this.mapLimit(group.links, 4, async (entry) => {
      try {
        const embed = await this.resolveEmbed(entry.url, 0);
        if (!embed) return [];
        return await this.extractVideo(embed, entry.server);
      } catch (e) {
        return [];
      }
    });
    const videos = [];
    const seen = {};
    results.forEach((items) => {
      (Array.isArray(items) ? items : []).forEach((item) => {
        if (!item || !item.url || seen[item.url]) return;
        seen[item.url] = true;
        videos.push(item);
      });
    });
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
