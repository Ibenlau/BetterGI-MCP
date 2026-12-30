// 测试里的假服务用：在规定的 18800–18999 里从随机位置起找一个空闲端口，几个工作树同时跑也不会撞。
/** 给了 port 就只用它（关掉再开时用），不给就找。返回用上的端口 */
export async function listenFree(server, port) {
  for (let p = port ?? 18800 + Math.floor(Math.random() * 150); ; p++) {
    const error = await new Promise((resolve) => {
      server.once('error', resolve);
      server.listen(p, '127.0.0.1', () => { server.off('error', resolve); resolve(null); });
    });
    if (!error) return p;
    if (port || error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error;
    if (p >= 18999) throw new Error('18800–18999 没有空闲端口');
  }
}
