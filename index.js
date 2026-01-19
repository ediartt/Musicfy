// DO NOT CHANGE FOLDER STRUCTURE DO NOT ADD NEW FILES YOU CAN ONLY FIX THE CODE IN THE EXIXTING FILES AND NO MOVING FILES IN NEW FOLDERS
const {
Client,
GatewayIntentBits,
SlashCommandBuilder,
ActionRowBuilder,
ButtonBuilder,
ButtonStyle
} = require("discord.js");

const {
joinVoiceChannel,
createAudioPlayer,
createAudioResource,
AudioPlayerStatus
} = require("@discordjs/voice");

const playdl = require("play-dl");
const fs = require("fs-extra");

const client = new Client({
intents: [
GatewayIntentBits.Guilds,
GatewayIntentBits.GuildVoiceStates
]
});

const TOKEN = "PUT_YOUR_BOT_TOKEN_HERE";

const importsDB = require("./database.json");
const playlistsDB = require("./playlists.json");
const serversDB = require("./servers.json");

const players = new Map();

function saveAll() {
fs.writeJsonSync("./database.json", importsDB, { spaces: 2 });
fs.writeJsonSync("./playlists.json", playlistsDB, { spaces: 2 });
fs.writeJsonSync("./servers.json", serversDB, { spaces: 2 });
}

function getServer(guildId) {
if (!serversDB.servers[guildId]) {
serversDB.servers[guildId] = {
queue: [],
autoplay: true,
nowPlaying: null
};
}
return serversDB.servers[guildId];
}

async function playNext(guildId, voiceChannel) {
const server = getServer(guildId);
if (!server.queue.length) return;

const track = server.queue.shift();
server.nowPlaying = track;

try {
const stream = await playdl.stream(track.url);
const resource = createAudioResource(stream.stream, {
inputType: stream.type
});

const player = players.get(guildId);
player.play(resource);
} catch {
playNext(guildId, voiceChannel);
}
}

client.once("ready", async () => {
console.log(`Logged in as ${client.user.tag}`);

const commands = [
new SlashCommandBuilder()
.setName("import-playlist")
.setDescription("Import a YouTube or Spotify playlist")
.addStringOption(o =>
o.setName("link").setDescription("Playlist link").setRequired(true)
),

new SlashCommandBuilder()
.setName("save-playlist")
.setDescription("Save imported playlist")
.addStringOption(o =>
o.setName("name").setDescription("Playlist name").setRequired(true)
)
.addStringOption(o =>
o.setName("privacy")
.setDescription("public or private")
.addChoices(
{ name: "Public", value: "public" },
{ name: "Private", value: "private" }
)
.setRequired(true)
),

new SlashCommandBuilder()
.setName("playlist-list")
.setDescription("List your playlists"),

new SlashCommandBuilder()
.setName("play-playlist")
.setDescription("Play a playlist")
.addStringOption(o =>
o.setName("name").setDescription("Playlist name").setRequired(true)
),

new SlashCommandBuilder().setName("queue").setDescription("Show queue"),
new SlashCommandBuilder().setName("skip").setDescription("Skip song"),
new SlashCommandBuilder().setName("stop").setDescription("Stop playback")
];

await client.application.commands.set(commands);
});

client.on("interactionCreate", async interaction => {
try {
if (interaction.isChatInputCommand()) {
const { commandName, user, guildId } = interaction;

// IMPORT
if (commandName === "import-playlist") {
const link = interaction.options.getString("link");
await interaction.reply("Importing playlist... 0%");

let tracks = [];

if (playdl.yt_validate(link) === "playlist") {
const pl = await playdl.playlist_info(link, { incomplete: true });
const vids = await pl.all_videos();

for (let i = 0; i < vids.length; i++) {
tracks.push({ title: vids[i].title, url: vids[i].url });
if (i % 10 === 0) {
await interaction.editReply(
`Importing playlist... ${Math.floor((i / vids.length) * 100)}%`
);
}
}
} else if (playdl.sp_validate(link) === "playlist") {
const sp = await playdl.spotify(link);
const songs = await sp.all_tracks();

for (let i = 0; i < songs.length; i++) {
const search = await playdl.search(
`${songs[i].name} ${songs[i].artists[0].name}`,
{ limit: 1 }
);
if (search.length) {
tracks.push({ title: search[0].title, url: search[0].url });
}
}
} else {
return interaction.editReply("Invalid playlist link.");
}

importsDB.imports[user.id] = tracks;
saveAll();

await user.send(`Playlist imported (${tracks.length} tracks).`);
interaction.editReply("Playlist imported. Check your DMs.");
}

// SAVE PLAYLIST
if (commandName === "save-playlist") {
const name = interaction.options.getString("name");
const privacy = interaction.options.getString("privacy");
const tracks = importsDB.imports[user.id];

if (!tracks) return interaction.reply("No imported playlist.");

if (!playlistsDB.saved[user.id]) playlistsDB.saved[user.id] = {};
playlistsDB.saved[user.id][name] = { privacy, tracks };

saveAll();
interaction.reply(`Playlist **${name}** saved as **${privacy}**.`);
}

// LIST PLAYLISTS
if (commandName === "playlist-list") {
const lists = playlistsDB.saved[user.id];
if (!lists) return interaction.reply("No playlists saved.");

const names = Object.entries(lists)
.map(([n, d]) => `• ${n} (${d.privacy})`)
.join("\n");

interaction.reply(names);
}

// PLAY
if (commandName === "play-playlist") {
const name = interaction.options.getString("name");
const vc = interaction.member.voice.channel;
if (!vc) return interaction.reply("Join a voice channel first.");

const playlist = playlistsDB.saved[user.id]?.[name];
if (!playlist) return interaction.reply("Playlist not found.");

const server = getServer(guildId);
server.queue.push(...playlist.tracks.sort(() => Math.random() - 0.5));

if (!players.has(guildId)) {
const connection = joinVoiceChannel({
channelId: vc.id,
guildId,
adapterCreator: vc.guild.voiceAdapterCreator
});

const player = createAudioPlayer();
players.set(guildId, player);
connection.subscribe(player);

player.on(AudioPlayerStatus.Idle, () => playNext(guildId, vc));
}

playNext(guildId, vc);

const row = new ActionRowBuilder().addComponents(
new ButtonBuilder()
.setCustomId("skip")
.setLabel("Skip")
.setStyle(ButtonStyle.Secondary),
new ButtonBuilder()
.setCustomId("stop")
.setLabel("Stop")
.setStyle(ButtonStyle.Danger)
);

interaction.reply({ content: "Playlist queued.", components: [row] });
}

if (commandName === "queue") {
const server = getServer(guildId);
if (!server.queue.length) return interaction.reply("Queue empty.");

interaction.reply(
server.queue
.slice(0, 10)
.map((t, i) => `${i + 1}. ${t.title}`)
.join("\n")
);
}

if (commandName === "skip") {
players.get(guildId)?.stop();
interaction.reply("Skipped.");
}

if (commandName === "stop") {
const server = getServer(guildId);
server.queue = [];
players.get(guildId)?.stop();
interaction.reply("Stopped and cleared queue.");
}
}

// BUTTONS
if (interaction.isButton()) {
const server = getServer(interaction.guildId);
const player = players.get(interaction.guildId);

if (interaction.customId === "skip") player?.stop();
if (interaction.customId === "stop") {
server.queue = [];
player?.stop();
}

interaction.reply({ content: "Done.", ephemeral: true });
}
} catch {
if (!interaction.replied) interaction.reply("Something went wrong.");
}
});

client.login(TOKEN);
