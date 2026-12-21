# Ideas: lessons

- **L-IDEA-01** Claim the idea with a conditional update on `song_id`, and delete the song the loser made. *Prevents:* two quick taps (or a double click) making two songs. *Test:* J-IDEA-03
- **L-IDEA-02** A `song_id` is only a link; check the song is still living before answering "already used". *Prevents:* an idea stuck on a deleted song with no way to start a new one. *Test:* J-IDEA-03
- **L-IDEA-03** Mongoose 9 rejects operator objects such as `{ $lt: id }` in a filter unless wrapped in `mongoose.trusted()`. *Prevents:* a 500 on the second page of the list. *Test:* J-IDEA-01
- **L-IDEA-04** The dashboard card catches its own failure and returns `null`. *Prevents:* a broken ideas lookup blanking the whole home screen. *Test:* J-IDEA-04
