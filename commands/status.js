const { EmbedBuilder } = require('discord.js');

function fmtUptime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d) parts.push(d + '\u0434');
  if (h || d) parts.push(h + '\u0447');
  parts.push(m + '\u043C');
  return parts.join(' ');
}

module.exports = {
  name: 'status',
  aliases: ['uptime', '\u0430\u043F\u0442\u0430\u0439\u043C', '\u0441\u0442\u0430\u0442\u0443\u0441'],
  description: '\u0421\u0442\u0430\u0442\u0443\u0441 \u0431\u043E\u0442\u0430: \u0430\u043F\u0442\u0430\u0439\u043C, \u043F\u0438\u043D\u0433, \u043F\u0430\u043C\u044F\u0442\u044C',
  async execute(message, args, client) {
    const mem = process.memoryUsage();
    const rssMb = (mem.rss / 1024 / 1024).toFixed(1);
    const heapMb = (mem.heapUsed / 1024 / 1024).toFixed(1);
    const guilds = client.guilds?.cache?.size ?? 0;
    const users = client.guilds?.cache?.reduce((acc, g) => acc + (g.memberCount || 0), 0) ?? 0;
    const ws = Math.round(client?.ws?.ping || 0);

    const embed = new EmbedBuilder()
      .setColor(0xe8e8f0)
      .setTitle('\u2699\uFE0F \u0421\u0442\u0430\u0442\u0443\u0441 \u0431\u043E\u0442\u0430')
      .addFields(
        { name: '\u0410\u043F\u0442\u0430\u0439\u043C', value: fmtUptime(process.uptime()), inline: true },
        { name: '\u041F\u0438\u043D\u0433 WS', value: ws + ' \u043C\u0441', inline: true },
        { name: '\u0421\u0435\u0440\u0432\u0435\u0440\u043E\u0432', value: String(guilds), inline: true },
        { name: '\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432 (\u043A\u0435\u0448)', value: String(users), inline: true },
        { name: '\u041F\u0430\u043C\u044F\u0442\u044C', value: rssMb + ' MB (heap ' + heapMb + ' MB)', inline: true },
        { name: 'Node', value: process.version, inline: true },
      )
      .setFooter({ text: 'HIKIGAYA // SYSTEM' });

    await message.reply({ embeds: [embed] });
  },
};
