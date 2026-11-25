# BARZ AI — Product Requirements and Vision

The source document for BARZ AI, as written by the product owner. Requirements in `docs/specs/` trace back to the section numbers here. Edit it only when the product owner changes the vision.

**Product category:** AI-powered music creation and songwriting platform
**Initial target market:** Pakistani Urdu-English rap artists
**Product type:** AI-assisted creative workspace

---

## 1. Product overview

BARZ AI is an AI-powered creative platform designed to help rappers and independent music artists write, develop, improve and produce their music.

The platform will initially focus on Pakistani Urdu rap, particularly the natural combination of Urdu, English, Roman Urdu and Punjabi expressions commonly found in contemporary Pakistani hip-hop.

Unlike generic AI lyric generators, BARZ AI aims to understand the actual creative process of rap songwriting. It will help artists develop ideas, construct meaningful lyrics, discover rhymes, improve punchlines, experiment with flows, organize songs and analyze their vocal performances.

The platform will act as an intelligent creative partner rather than simply generating complete songs on behalf of artists.

An artist should be able to bring an idea, emotion, experience or unfinished verse and use BARZ AI to develop it into a more complete musical creation.

The ultimate vision is to create a dedicated AI-powered creative studio for independent rap artists.

## 2. Vision and objectives

The primary vision is to make professional-level creative assistance more accessible to independent rappers, particularly those who do not have access to professional songwriters, producers or recording studios.

BARZ AI aims to:

- Help rappers overcome writer's block and develop original ideas.
- Improve lyric writing through intelligent rhyme, flow and wordplay assistance.
- Understand Urdu-English code-switching naturally.
- Help artists develop complete songs from initial concepts.
- Provide feedback on lyrical structure and vocal delivery.
- Allow artists to record, organize and manage their musical projects.
- Make music creation more accessible to emerging and independent artists.
- Provide an integrated creative workspace instead of requiring multiple disconnected applications.

## 3. Target audience

1. **Independent rappers:** artists who write and create their own music without professional songwriting teams.
2. **Emerging artists:** beginners who want to learn rap songwriting and improve their lyrical abilities.
3. **Underground hip-hop artists:** artists experimenting with different styles, languages and musical expressions.
4. **Music producers:** individuals who collaborate with rappers and help develop their music.
5. **Songwriters:** creative individuals who write lyrics, hooks and verses for themselves or other artists.

The initial focus is Pakistani artists working with Urdu-English rap, with support for Punjabi and broader multilingual songwriting.

## 4. Core product modules and functional requirements

### 4.1 AI Lyric Studio

The AI Lyric Studio is the central feature of BARZ AI. It provides an interactive writing environment where artists can write their own lyrics and receive intelligent suggestions and feedback.

**A. Multilingual lyric writing**
- Support Urdu, English, Roman Urdu and natural combinations of these languages.
- Allow artists to switch between languages within the same verse.
- Understand commonly used expressions, slang and conversational language.
- Support Punjabi expressions and vocabulary.
- Preserve the intended meaning and language style of the artist.

**B. AI lyric assistance**
- Generate lyric suggestions based on an artist's concept or initial lines.
- Suggest alternative versions of existing bars.
- Continue unfinished verses.
- Suggest hooks, choruses and bridges.
- Help artists express emotions, experiences and ideas more effectively.
- Offer multiple creative directions rather than forcing a single generated result.
- Allow artists to request specific improvements without changing the original meaning.

**C. Rhyme finder**
- Suggest rhyming words and phrases in Urdu, English and mixed-language lyrics.
- Identify end rhymes and internal rhymes.
- Suggest multisyllabic rhymes.
- Provide rhymes based on pronunciation rather than spelling alone.
- Suggest natural combinations of Urdu and English words.
- Avoid unnatural or forced rhymes.

**D. Punchline and wordplay assistant**
- Suggest punchline directions.
- Help develop metaphors, similes and double meanings.
- Identify opportunities for wordplay.
- Suggest alternative expressions for a particular idea.
- Help improve the impact of individual bars.

**E. Lyric improvement and feedback**
- Analyze written verses.
- Identify repetitive or weak expressions.
- Suggest improvements in vocabulary and lyrical structure.
- Highlight rhyme patterns and inconsistencies.
- Provide feedback on the overall meaning and coherence of a verse.
- Allow artists to compare their original lyrics with suggested versions.

### 4.2 AI Songwriting Partner

A conversational AI songwriting assistant that understands the artist's current song and helps throughout the creative process. Rather than treating every request as an independent prompt, the assistant understands the context of the entire song.

- Allow artists to describe a song idea, story, emotion or theme.
- Help develop song concepts and central messages.
- Suggest possible song titles.
- Help develop hooks and choruses.
- Assist with writing and organizing verses.
- Maintain awareness of previously written lyrics.
- Remember the intended theme, tone and direction of the current song.
- Suggest improvements while preserving the artist's creative identity.
- Allow artists to brainstorm ideas through natural conversation.
- Support iterative writing, where artists can repeatedly refine their work.

**Example journey.** An artist starts a new song and says: "I want to write something about fake friendships, betrayal and people who only show up when you become successful." The AI helps the artist:

1. Explore the central concept.
2. Decide the emotional direction of the track.
3. Develop a song title and theme.
4. Brainstorm hook ideas.
5. Construct verses.
6. Improve individual bars and rhymes.
7. Review the complete song for consistency.

The artist remains in control of every creative decision.

### 4.3 Flow and Lyric Structure Analyzer

Analyzes written lyrics and helps artists understand their rhythmic and lyrical structure.

- Analyze syllable counts within individual bars.
- Identify differences in bar length.
- Detect end-rhyme patterns.
- Identify internal rhymes.
- Highlight repetitive rhyme structures.
- Provide suggestions for improving rhythmic consistency.
- Identify potentially difficult phrases to deliver naturally.
- Suggest alternative wording that may fit a particular rhythmic structure.
- Help artists experiment with different flow patterns.

The system provides understandable feedback rather than simply displaying technical measurements.

### 4.4 Vocal Recording and Upload

Artists can record their own vocals or upload previously recorded audio.

- Record vocals directly within the platform.
- Upload existing vocal recordings.
- Play, pause and review recordings.
- View audio waveforms.
- Associate recordings with specific songs and lyric versions.
- Save multiple recording takes.
- Compare different vocal performances.
- Organize recordings according to song projects.
- Allow artists to revisit previous recordings.

The purpose of this module is to connect the songwriting experience with actual vocal performance.

### 4.5 AI Audio and Delivery Analyzer

Analyzes recorded rap performances and provides useful feedback.

**A. Audio analysis**
- Estimate the BPM of uploaded beats or recordings.
- Display audio waveforms.
- Identify basic audio characteristics.
- Analyze the timing of vocal delivery.
- Provide basic feedback about recording consistency.

**B. Flow and delivery feedback**
- Analyze how lyrics are delivered relative to the beat.
- Identify potential timing inconsistencies.
- Highlight sections where the delivery may feel rushed or delayed.
- Identify pauses and possible breathing points.
- Analyze approximate syllable timing.
- Provide suggestions for improving delivery consistency.

**C. Recording feedback**
- Help artists review their vocal recordings.
- Identify potentially unclear vocal sections.
- Provide basic feedback about pronunciation and clarity where possible.
- Allow artists to compare different takes.

The analyzer provides suggestions and guidance rather than claiming to objectively judge artistic quality.

### 4.6 Beat and Song Development Workspace

Helps artists organize the musical direction and structure of their songs.

- Allow artists to upload and organize instrumental beats.
- Maintain a personal beat library.
- Categorize beats by mood, genre, BPM and other relevant attributes.
- Help artists discover suitable beats based on their song concepts.
- Provide BPM information where available.
- Suggest suitable song structures.
- Help organize intros, hooks, verses, bridges and outros.
- Allow artists to associate lyrics, beats and recordings with the same song project.

The initial version focuses on beat organization, discovery and song development rather than replacing professional music production software.

## 5. Artist workspace and project management

Every registered artist has a personal workspace where their creative work is organized.

**A. Artist profile**
- Create and manage an artist profile.
- Add an artist name, biography and profile picture.
- Define preferred music genres and languages.
- Maintain a personal creative workspace.

**B. Song management**
- Create new song projects.
- Save unfinished songs.
- Edit and organize lyrics.
- Maintain multiple versions of the same song.
- Store associated recordings and beats.
- Add song descriptions, themes and creative notes.
- Track the progress of each song.

**C. Creative history**
- Access previously created songs.
- Recover earlier lyric versions.
- Compare different versions.
- Revisit previous AI suggestions.
- Maintain a history of creative changes.

## 6. Overall user experience

BARZ AI should provide a simple, creative and intuitive experience. It should not feel like a complicated business application. It should feel like a personal music studio.

Expected journey:

1. An artist creates an account and sets up their profile.
2. The artist enters their creative workspace.
3. They create a new song project.
4. They describe their concept or begin writing lyrics.
5. They use the AI co-writer to develop their ideas.
6. They explore rhyme suggestions and improve their bars.
7. They analyze the song's rhyme and rhythmic structure.
8. They upload or select an instrumental.
9. They record their vocals.
10. They receive AI-generated feedback on their delivery.
11. They save the final version and continue developing the song.

All these activities are connected through the same song project.

## 7. AI behaviour and creative guidelines

The AI should:

- Understand natural Urdu-English code-switching.
- Recognize Roman Urdu variations and common spellings.
- Understand the context of rap lyrics rather than interpreting every line literally.
- Recognize the difference between conversational language and formal Urdu.
- Avoid unnecessarily converting English words into Urdu.
- Avoid producing forced rhymes or unnatural vocabulary.
- Understand metaphors, expressions and cultural references where possible.
- Preserve the artist's original meaning and intended emotion.
- Offer suggestions instead of automatically replacing original work.
- Allow artists to accept, reject or modify every suggestion.
- Maintain the context of each song throughout the writing process.
- Support different moods and creative directions, including introspective, aggressive, emotional, storytelling and experimental rap.

The platform encourages originality and artistic expression. It does not imitate the distinctive voice, identity or copyrighted lyrics of specific artists.

## 8. Semester MVP scope

| Feature | MVP requirements |
|---|---|
| User accounts | Artist registration, login and profiles |
| Song workspace | Create, edit and save songs |
| AI co-writer | Context-aware songwriting assistant |
| Rhyme engine | Urdu-English rhyme suggestions |
| Lyric improvement | Bar rewriting, punchlines and feedback |
| Flow analyzer | Syllable counts and rhyme pattern analysis |
| Recording | Record and upload vocals |
| Audio analyzer | Basic BPM, timing and waveform analysis |
| Project dashboard | Manage songs, versions and drafts |

**Highest priority:** AI Lyric Studio; Urdu-English rhyme intelligence; context-aware AI songwriting partner; song creation and management.
**Second priority:** flow and lyric structure analysis; vocal recording and upload; basic audio analysis.
**Supporting:** artist profiles; song project dashboard; saved versions and creative history.

The primary objective is an integrated experience rather than many incomplete standalone features.

## 9. Future scope

Not required for the MVP: advanced AI beat generation; AI-assisted instrumental composition; advanced vocal analysis and delivery coaching; vocal effects and basic mixing assistance; music video and lyric video creation; artist collaboration and shared songwriting; producer and beat marketplaces; artist communities and creative challenges; release planning; promotion and audience analytics; distribution platform integration; advanced multilingual support.

## 10. Expected outcome

A working AI-powered songwriting and music development platform designed around Urdu-English rap artists. The final demonstration shows a complete creative workflow: an artist opens BARZ AI, creates a new song, describes an idea, develops a hook, writes a verse with AI assistance, receives rhyme and flow feedback, records their delivery and reviews the resulting audio analysis.

The system demonstrates how AI can support an actual creative process rather than simply generating text.

## 11. Long-term vision

A dedicated creative ecosystem for independent rap artists, starting with Pakistan's Urdu-English hip-hop community: easier for emerging artists to develop their writing, experiment with music, collaborate and produce original work without expensive professional resources.

**BARZ AI — Write your story. Find your flow. Create your sound.**
