function renderVocabulary() {
  vocabularyTests.render();
}

const vocabularyTests = (() => {
  const el = id => document.getElementById(id);
  const esc = escapeHtml;
  const dialog = el('vt-dialog');
  const form = el('vt-form');
  const studentSelect = el('vt-student');
  const bookButton = el('vt-book');
  let selectedBookId = '';
  const catalog = [
    ['능률보카', ['중등 기본', '중등 필수', '중등 심화']],
    ['워드맥스', ['중등 기본', '중등 필수', '중등 심화']],
    ['어휘끝', ['필수', '심화', '고교필수']]
  ];
  const books = () => state.vocabularyBooks;
  const results = () => state.vocabularyResults;
  const assignments = () => state.vocabularyAssignments;
  const bookById = id => books().find(book => book.id === id);
  const studentById = id => students.find(student => String(student.id) === String(id));
  const selectedStudent = () => studentById(studentSelect.value);
  const selectedBook = () => bookById(selectedBookId);
  const active = student => ['신규','재원'].includes(student.status);
  const termKey = term => term.trim().toLowerCase();
  const option = (value, label) => `<option value="${esc(value)}">${esc(label)}</option>`;
  const studentLabel = student => [student.name, studentGradeLabel(student), student.className, '#' + student.id].filter(Boolean).join(' · ');
  const bookLabel = book => [...new Set([book.title, book.textbook, book.unit].filter(Boolean))].join(' · ');
  const wordsFrom = text => [...new Map(String(text || '').split(/[,;\n\r，、]+/).map(w => w.trim()).filter(Boolean).map(w => [termKey(w),w])).values()];
  const wrongWords = result => result.wrongWords || wordsFrom(result.incorrect);
  const pending = result => result.pending ?? wrongWords(result);
  const dateISO = date => date.toISOString().slice(0,10);
  const shift = (iso, days) => dateISO(new Date(Date.parse(iso) + days * 86400000));
  const now = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const reviewDate = result => result.reviewDate || shift(result.date, 1);
  const scope = result => result.scope || bookById(result.bookId)?.unit || '범위 미기록';
  const scoreText = result => result.score == null ? '점수 미입력' : Number(result.score) + '점';
  let day = now();

  function assigned(student, book) {
    return assignments().some(item => item.bookId === book.id && (
      item.targetType === '학생' ? String(item.studentId) === String(student.id) :
      isAssignedClassName(student.className) && item.targetValue === student.className
    ));
  }

  function studentBooks(student) {
    const available = books().filter(book => assigned(student, book));
    const past = books().filter(book => !available.includes(book) &&
      results().some(r => r.studentId === student.id && r.bookId === book.id));
    return {available,past};
  }

  function fillBooks(preferred) {
    const student = selectedStudent();
    const {available,past} = student ? studentBooks(student) : {available:[],past:[]};
    const visible = [...available,...past];
    selectedBookId = visible.some(book => book.id === preferred) ? preferred : '';
    if (preferred === undefined && visible.length === 1) selectedBookId = visible[0].id;
    const book = selectedBook();
    const label = book ? bookLabel(book) + (past.includes(book) ? ' · 이전 교재' : '')
      : visible.length ? '전체 교재' : '교재 선택';
    bookButton.textContent = label;
    bookButton.title = label;
    bookButton.setAttribute('aria-label', '단어책 · ' + label);
    bookButton.disabled = !student;
    el('vt-assign').disabled = !student || !active(student);
    el('vt-add').disabled = !student || !active(student) || !available.length || past.includes(book);
  }

  function render() {
    const previous = studentSelect.value;
    const bookId = previous ? selectedBookId : undefined;
    const roster = students.filter(student => active(student) || results().some(r => r.studentId === student.id));
    studentSelect.innerHTML = option('', '학생 선택') + roster.map(s => option(s.id, studentLabel(s))).join('');
    const preferred = previous || String(state.selected);
    if (roster.some(s => String(s.id) === preferred)) studentSelect.value = preferred;
    else if (roster.length) studentSelect.value = roster[0].id;
    fillBooks(bookId);
    renderCalendar();
    renderLibrary();
  }

  function history() {
    return results().filter(r => String(r.studentId) === studentSelect.value && (!selectedBookId || r.bookId === selectedBookId))
      .sort((a,b) => b.date.localeCompare(a.date));
  }

  function renderCalendar() {
    const items = history();
    const first = day.slice(0,7) + '-01';
    const start = new Date(first).getUTCDay();
    const length = new Date(Date.UTC(Number(first.slice(0,4)), Number(first.slice(5,7)), 0)).getUTCDate();
    const current = now();
    el('vt-month').textContent = formatMonth(first.slice(0,7));
    let calendar = [...'일월화수목금토'].map(label => `<b>${label}</b>`).join('') + '<span></span>'.repeat(start);
    for (let index = 0; index < length; index++) {
      const date = shift(first, index);
      const exams = items.filter(r => r.date === date);
      const reviews = items.filter(r => pending(r).length && reviewDate(r) === date);
      const summary = exams.length === 1 ? scoreText(exams[0]) : '시험 ' + exams.length;
      calendar += `<button data-date="${date}" aria-pressed="${date === day}" ${date === current ? 'aria-current="date"' : ''}>
        <strong>${index+1}</strong>
        ${exams.length ? `<span class="vt-score">${summary}</span>` : ''}
        ${reviews.length ? `<span class="vt-due">복습 ${reviews.length}</span>` : ''}
      </button>`;
    }
    el('vt-days').innerHTML = calendar;
    const exams = items.filter(r => r.date === day);
    const reviews = items.filter(r => pending(r).length && reviewDate(r) === day);
    const examCards = exams.map(r => `<article>
      <div class="vt-row"><strong>${esc(bookById(r.bookId)?.title || '단어책')} · ${esc(scope(r))}</strong><b class="vt-score">${scoreText(r)}</b></div>
      <p>${esc(r.kind || '단어시험')}${r.total ? ' · ' + (r.total - wrongWords(r).length) + '/' + r.total + '개 정답' : ''}</p>
      <p>오답 ${wrongWords(r).length}개 · ${esc(wrongWords(r).join(', ') || '없음')}</p>
      ${r.action ? `<p>지도 · ${esc(r.action)}</p>` : ''}
      ${r.note ? `<p>${esc(r.note)}</p>` : ''}
      ${pending(r).length ? reviewButton(r) : wrongWords(r).length ? '<b class="vt-done">복습 완료</b>' : ''}
    </article>`).join('');
    el('vt-detail').innerHTML = `<div class="vt-row"><h2>${day} · 시험 ${exams.length}건</h2></div>
      ${examCards || '<p class="vt-help">이날의 시험 기록이 없습니다.</p>'}
      ${reviews.length ? '<h3>이날 복습할 단어</h3>' + reviews.map(reviewRow).join('') : ''}
      <button class="btn" data-add ${el('vt-add').disabled ? 'disabled' : ''}>${day.slice(5)} 시험 기록</button>`;
    const queue = items.filter(r => pending(r).length).sort((a,b) => reviewDate(a).localeCompare(reviewDate(b)));
    const due = queue.filter(r => reviewDate(r) <= current);
    const counts = new Map();
    for (const result of items) {
      for (const word of wrongWords(result)) {
        const key = termKey(word);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
    const repeated = [...counts].filter(([,count]) => count > 1).sort((a,b) => b[1]-a[1]);
    el('vt-review').innerHTML = `<h2>복습 목록 · 오늘까지 ${due.length}건 / 전체 ${queue.length}건</h2>
      ${repeated.length ? `<p>반복 오답 · ${repeated.map(([word,count]) => esc(word) + ' ' + count + '회').join(' · ')}</p>` : ''}
      ${queue.map(reviewRow).join('') || '<p class="vt-help">복습할 단어가 없습니다.</p>'}`;
  }

  function reviewButton(result) {
    return `<button class="btn" data-review="${esc(result.id)}">오답 확인 · 재시험</button>`;
  }

  function reviewRow(result) {
    const date = reviewDate(result);
    const status = date < now() ? '기한 지남' : date === now() ? '오늘' : '예정';
    return `<article class="vt-row"><div><b class="vt-due">${date} · ${status}</b>
      <strong> ${esc(bookById(result.bookId)?.title)} · ${esc(scope(result))}</strong>
      <p>${esc(pending(result).join(', '))} · ${esc(result.action || '오답 복습')}</p></div>${reviewButton(result)}</article>`;
  }

  let busy = false;
  let ready = false;
  const status = el('vt-sync');
  const importButton = el('vt-import');

  function setBusy(value) {
    busy = value;
    for (const id of ['vt-student','vt-book','vt-assign','vt-add','open-vocab-dialog','vt-library','vt-detail','vt-review','vt-import']) {
      el(id).inert = busy || !ready;
    }
    el('vt-refresh').disabled = busy;
    form.inert = vocabularyForm.inert = busy;
    el('vt-close').disabled = busy;
  }

  async function fetchRows(table, order) {
    const rows = [];
    while (true) {
      const page = await cloud(`${table}?select=*&order=${order},id&offset=${rows.length}&limit=500`);
      rows.push(...page);
      if (page.length < 500) return rows;
    }
  }

  async function refresh(preferred) {
    if (busy || currentUserRole !== 'admin') return;
    setBusy(true);
    ready = false;
    status.textContent = 'Supabase에서 단어시험 기록을 불러오는 중입니다.';
    try {
      if (!vocabularyRosterReady) throw new Error('roster');
      const [bookRows, assignmentRows, resultRows] = await Promise.all([
        fetchRows('vocabulary_books','created_at.desc'),
        fetchRows('vocabulary_assignments','assigned_at.desc'),
        fetchRows('vocabulary_results','created_at.desc')
      ]);
      state.vocabularyBooks = bookRows.map(b => ({
        ...b, className:b.class_name, createdAt:b.created_at
      }));
      state.vocabularyAssignments = assignmentRows.map(a => ({
        id:a.id, bookId:a.book_id, assignedAt:a.assigned_at, studentId:a.student_id,
        targetType:a.class_name ? '반' : '학생', targetValue:a.class_name
      }));
      state.vocabularyResults = resultRows.map(r => ({
        ...r, studentId:Number(r.student_id), bookId:r.book_id, date:r.exam_date,
        wrongWords:r.wrong_words, reviewDate:r.review_date, sourceId:r.source_id
      }));
      render();
      if (preferred !== undefined) {
        fillBooks(preferred);
        renderCalendar();
      }
      importButton.hidden = !legacyBatch().books.length;
      ready = true;
      status.textContent = '';
    } catch {
      status.textContent = '단어시험 기록을 불러오지 못했습니다. Supabase 연결을 확인하고 새로고침하세요.';
    } finally {
      setBusy(false);
    }
  }

  function legacyBatch() {
    const results = legacyVocabulary.results.map(r => ({
      ...r, scope:r.scope || legacyVocabulary.books.find(b => b.id === r.bookId)?.unit || '범위 미기록',
      kind:r.kind || '단어시험', wrongWords:wrongWords(r), pending:pending(r),
      reviewDate:pending(r).length ? reviewDate(r) : r.reviewDate || null
    })).reverse();
    const assignments = legacyVocabulary.assignments.filter(a => a.id !== 'va1');
    const books = legacyVocabulary.books.filter(b => b.id !== 'vb1' ||
      results.some(r => r.bookId === b.id) || assignments.some(a => a.bookId === b.id));
    return {books,assignments,results,importing:true};
  }

  async function persist(batch, preferred) {
    if (busy || !ready || currentUserRole !== 'admin') return false;
    setBusy(true);
    try {
      const saved = await cloud('rpc/save_vocabulary',{method:'POST',body:JSON.stringify({batch})});
      if (saved !== true) throw new Error('save');
      if (batch.importing) {
        const previous = {...legacyVocabulary};
        Object.assign(legacyVocabulary,{books:[],assignments:[],results:[]});
        try { save(); } catch { Object.assign(legacyVocabulary,previous); }
      }
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
    dialog.close();
    closeVocabularyDialog();
    await refresh(preferred);
    if (batch.results?.length || batch.review) {
      const recent = await cloudOptional('learning_records?select=id,student_id,record_date,progress,homework,level,memo&order=created_at.desc&limit=200');
      if (recent.ok) state.records = recent.data.map(r => ({
        ...r, studentId:Number(r.student_id), date:r.record_date
      }));
      else if (ready) status.textContent = '시험 기록은 저장했습니다. 학습기록은 다시 로그인해 확인하세요.';
    }
    return true;
  }

  importButton.onclick = async () => {
    const batch = legacyBatch();
    const unmatched = batch.results.some(r => !studentById(r.studentId) ||
      (r.studentName && studentById(r.studentId).name !== r.studentName)) ||
      batch.assignments.some(a => a.targetType === '학생' && studentById(a.studentId)?.name !== a.targetValue);
    if (unmatched) {
      status.textContent = '기존 기록과 현재 명단이 일치하지 않습니다. 원본을 보존했습니다.';
      return;
    }
    if (!confirm(`이 브라우저의 단어책 ${batch.books.length}권, 배정 ${batch.assignments.length}건, 시험 ${batch.results.length}건을 가져올까요?`)) return;
    if (await persist(batch)) toast('기존 단어시험 기록을 가져왔습니다.');
    else status.textContent = '가져오기 실패 · 기존 기록은 이 브라우저에 보존했습니다.';
  };
  el('vt-refresh').onclick = () => refresh(selectedBookId);

  function showForm(title, fields, submit, handler) {
    el('vt-heading').textContent = title;
    form.oninput = null;
    form.innerHTML = fields + `<p id="vt-error" role="alert"></p><div class="form-actions">
      <button class="btn" type="button" id="vt-cancel">취소</button><button class="btn primary" type="submit">${submit}</button></div>`;
    el('vt-cancel').onclick = () => dialog.close();
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy) return;
      const error = await handler(new FormData(form));
      if (error) el('vt-error').textContent = error;
    };
    dialog.showModal();
  }

  function assign(book, student, className) {
    return {
      id: 'va' + crypto.randomUUID(), bookId: book.id, targetType: student ? '학생' : '반',
      targetValue: student?.name || className, studentId: student?.id ?? null, assignedAt: now()
    };
  }

  function openBookPicker(preferredId) {
    const student = selectedStudent();
    if (!student || busy || !ready) return;
    const {available,past} = studentBooks(student);
    const canAssign = active(student);
    const normalize = title => termKey(title).replace(/\s+/g,'');
    const standard = new Set();
    const choices = new Map();

    function choice(book, label, existing = false) {
      const key = String(choices.size);
      choices.set(key,{book,existing});
      const selected = existing && selectedBookId === (book?.id || '');
      return `<button type="button" class="btn vt-choice" data-choice="${key}" aria-pressed="${selected}">
        <span>${esc(label)}</span>${existing ? '' : '<small>배정</small>'}</button>`;
    }

    const current = available.concat(past);
    const filters = current.length ? `<section><h3>내 교재</h3><div class="vt-choices">
      ${choice(null,'전체 교재',true)}
      ${current.map(book => choice(book,bookLabel(book)+(past.includes(book)?' · 이전 교재':''),true)).join('')}
    </div></section>` : '';
    const groups = canAssign ? catalog.map(([series,levels],index) => {
      const buttons = levels.map((level,position) => {
        const title = series+' '+level;
        standard.add(normalize(title));
        const id = 'vb-catalog-'+(index+1)+'-'+(position+1);
        const book = available.find(b => normalize(b.title) === normalize(title)) ||
          bookById(id) || books().find(b => normalize(b.title) === normalize(title)) ||
          {id,title,level:level.startsWith('고교')?'고등':'중등',words:[],createdAt:now()};
        return choice(book,title,available.includes(book));
      });
      return `<section><h3>${series}</h3><div class="vt-choices">${buttons.join('')}</div></section>`;
    }).join('') : '';
    const others = books().filter(b => !available.includes(b) && !standard.has(normalize(b.title)));
    const custom = canAssign ? `
      ${others.length ? `<section><h3>기타 등록 교재</h3><div class="vt-choices">
        ${others.map(b => choice(b,bookLabel(b))).join('')}</div></section>` : ''}
      <details><summary>교재명 직접 입력</summary>
        <div class="vt-row"><input name="title" maxlength="60" aria-label="교재명" placeholder="교재명">
        <button class="btn primary" type="submit">배정 저장</button></div>
      </details>` : '';
    el('vt-heading').textContent = '단어책 선택';
    form.oninput = null;
    form.innerHTML = `<strong>${esc(studentLabel(student))}</strong>
      <p class="vt-help">${canAssign ? '‘배정’ 표시가 있는 책은 클릭하면 이 학생에게 바로 배정됩니다.' : '이전 시험 기록을 확인할 수 있습니다.'}</p>
      ${filters}${groups}${custom}<p id="vt-error" role="alert"></p>`;

    async function select(book,filterOnly = false) {
      if (busy || !ready) return;
      if (filterOnly || !book || assigned(student,book)) {
        dialog.close();
        fillBooks(book?.id || '');
        renderCalendar();
        return;
      }
      const batch = {books:bookById(book.id) ? [] : [book], assignments:[assign(book,student)]};
      if (!await persist(batch,book.id)) {
        el('vt-error').textContent = '배정 저장 실패 · 연결을 확인하고 다시 시도하세요.';
        return;
      }
      toast(student.name+' 학생에게 '+book.title+' 교재를 배정했습니다.');
    }

    for (const button of form.querySelectorAll('[data-choice]')) {
      const {book,existing} = choices.get(button.dataset.choice);
      button.onclick = () => select(book,existing);
      if (book?.id === preferredId) button.autofocus = true;
    }
    form.onsubmit = event => {
      event.preventDefault();
      const title = form.elements.title?.value.trim();
      if (!title) {
        el('vt-error').textContent = '교재명을 입력해주세요.';
        return;
      }
      const book = [...choices.values()].map(item => item.book).find(b => b && normalize(b.title) === normalize(title));
      select(book || {id:'vb'+crypto.randomUUID(),title,level:studentGradeLabel(student),words:[],createdAt:now()});
    };
    dialog.showModal();
  }

  function examForm(source) {
    const student = selectedStudent();
    const choices = books().filter(book => assigned(student, book));
    const book = source ? bookById(source.bookId) : selectedBook() || choices[0];
    if (!student || !book) return;
    const examDay = source && day !== reviewDate(source) ? [now(),source.date].sort().pop() : day;
    const options = source ? [book] : choices;
    showForm(source ? '오답 재시험' : '단어시험 결과', `<strong>${esc(studentLabel(student))}</strong>
      <div class="vocab-form-grid">
        <label>시험일<input required type="date" name="date" value="${examDay}" min="${source?.date || '1900-01-01'}" max="9999-12-30"></label>
        <label>단어책<select name="book">${options.map(b => option(b.id,bookLabel(b))).join('')}</select></label>
        <label class="full">시험 내용 · 범위<input required maxlength="100" name="scope" placeholder="예: Day 3~4 · 1~30번"></label>
        <label>시험 유형<select name="kind">${(source ? ['오답 재시험'] : ['영어 → 뜻','뜻 → 영어','혼합','누적 복습']).map(k => option(k,k)).join('')}</select></label>
        <label>출제 수<input name="total" type="number" required min="1" max="5000" step="1"></label>
      </div>
      <div><strong>틀린 단어만 선택하세요</strong><div id="vt-words"></div></div>
      <label id="vt-extra">직접 입력한 오답<textarea name="extra" maxlength="2000" placeholder="단어를 쉼표 또는 줄바꿈으로 구분하세요."></textarea></label>
      <div id="vt-score" role="status"></div>
      <label id="vt-perfect"><input type="checkbox" name="perfect">오답 없음 · 모두 맞았습니다</label>
      <label>다시 지도할 내용<select name="action">${['오답 재시험','철자 쓰기','뜻 다시 외우기','발음 확인','예문 연습','누적 복습'].map(k => option(k,k)).join('')}</select></label>
      <label>지도 메모<input name="note" maxlength="300" placeholder="예: 헷갈리는 단어를 예문으로 비교하기"></label>
      <label>다음 복습일<input type="date" name="review" required max="9999-12-31"></label>
      <div class="vt-row">${[1,3,7].map(n => `<button type="button" class="btn" data-delay="${n}">${n}일 후</button>`).join('')}</div>`,
      '결과 저장', async data => {
        const wrong = getWrong();
        const total = Number(data.get('total'));
        const range = data.get('scope').trim();
        if (!range) return '시험 범위를 입력해주세요.';
        if (!wrong.length && !data.has('perfect')) return '오답이 없다면 전부 맞았음을 확인해주세요.';
        if (wrong.length > total) return '오답 수가 출제 수보다 많습니다.';
        if (wrong.length && data.get('review') <= data.get('date')) return '복습일은 시험일 이후로 지정해주세요.';
        const result = {
          id:'vr'+crypto.randomUUID(), studentId:student.id, bookId:data.get('book'),
          date:data.get('date'), scope:range, kind:data.get('kind'), total, wrongWords:wrong,
          score:Math.round((total-wrong.length)*100/total), action:wrong.length ? data.get('action') : '',
          note:data.get('note').trim(), reviewDate:wrong.length ? data.get('review') : '',
          sourceId:source?.id || null, sourceRevision:source?.revision, pending:wrong
        };
        if (!await persist({results:[result]},result.bookId)) {
          return '저장 실패 · 연결 또는 최신 복습 상태를 확인해주세요.';
        }
        day = result.date;
        if (ready) renderCalendar();
        toast('시험 결과를 저장했습니다.');
      });
    const fields = form.elements;
    fields.book.value = book.id;
    fields.total.readOnly = Boolean(source);
    el('vt-extra').hidden = Boolean(source);
    function getWrong() {
      const selected = [...form.querySelectorAll('[name="word"]:checked')].map(input => input.value);
      return source ? selected : wordsFrom([...selected,fields.extra.value].join('\n'));
    }
    function updateScore() {
      const count = getWrong().length;
      const total = Number(fields.total.value);
      el('vt-score').textContent = !count && !fields.perfect.checked
        ? '틀린 단어를 선택하거나 오답 없음을 체크하세요.'
        : total && count <= total
        ? `정답 ${total-count}개 · 오답 ${count}개 · ${Math.round((total-count)*100/total)}점`
        : '출제 수와 오답 수를 확인해주세요.';
      el('vt-perfect').hidden = Boolean(count);
      if (count) fields.perfect.checked = false;
      fields.perfect.disabled = Boolean(count);
      fields.review.disabled = fields.action.disabled = !count;
      for (const button of form.querySelectorAll('[data-delay]')) button.disabled = !count;
    }
    function loadWords() {
      const choice = bookById(fields.book.value);
      const terms = source ? pending(source) : choice.words.map(w => w.term);
      fields.scope.value = source ? scope(source) : choice.unit || '';
      fields.total.value = terms.length || '';
      fields.extra.value = '';
      el('vt-words').innerHTML = terms.map(word => `<label><input type="checkbox" name="word" value="${esc(word)}">${esc(word)}</label>`).join('')
        || '<p class="vt-help">아래에 틀린 단어를 직접 입력하세요.</p>';
      updateScore();
    }
    function setReview(days) {
      if (!fields.date.value) return;
      fields.review.min = shift(fields.date.value,1);
      fields.review.value = shift(fields.date.value,days);
    }
    fields.book.onchange = loadWords;
    fields.date.oninput = () => setReview(1);
    form.oninput = updateScore;
    for (const button of form.querySelectorAll('[data-delay]')) {
      button.onclick = () => setReview(Number(button.dataset.delay));
    }
    setReview(1);
    loadWords();
  }

  function reviewForm(result) {
    showForm('오답 확인 · 재시험', `<strong>${esc(scope(result))} · ${esc(result.action || '오답 복습')}</strong>
      <p>다시 확인할 단어를 선택하세요. 체크한 단어만 다음 복습에 남습니다.</p>
      <div id="vt-words">${pending(result).map(word => `<label><input type="checkbox" name="word" value="${esc(word)}" checked>${esc(word)}</label>`).join('')}</div>
      <label>복습 예정일<input name="review" type="date" min="${shift(result.date,1)}" value="${reviewDate(result)}" required></label>
      <button class="btn" type="button" id="vt-retest">점수를 기록하는 재시험</button>`,
      '복습 상태 저장', async data => {
        const review = {id:result.id, revision:result.revision, pending:data.getAll('word'), reviewDate:data.get('review')};
        if (!await persist({review},selectedBookId)) return '복습 상태를 저장하지 못했습니다. 최신 기록을 확인하세요.';
      });
    el('vt-retest').onclick = () => {
      dialog.close();
      examForm(result);
    };
  }

  function renderLibrary() {
    const query = termKey(el('vocab-search').value);
    const matches = books().filter(book => termKey(bookLabel(book) + ' ' + book.level).includes(query));
    const book = matches.find(b => b.id === state.selectedVocabularyBook) || matches[0];
    el('vocab-list-count').textContent = matches.length + '권';
    el('vocab-list').innerHTML = matches.map(b => `<button type="button" class="vocab-list-item ${book === b ? 'active' : ''}" data-book="${esc(b.id)}">
      <strong>${esc(bookLabel(b))}</strong><span>${b.words.length}단어</span></button>`).join('');
    if (!book) {
      el('vocab-detail').textContent = '단어책이 없습니다.';
      return;
    }
    const targets = assignments().filter(a => a.bookId === book.id);
    const classes = [...new Set(students.filter(active).map(s => s.className).filter(isAssignedClassName))];
    const rows = book.words.map((w,i) => `<tr><td>${i+1}</td><td>${esc(w.term)}</td><td>${esc(w.meaning)}</td><td>${esc(w.part)}</td><td>${esc(w.example)}</td></tr>`).join('');
    el('vocab-detail').innerHTML = `<h3>${esc(bookLabel(book))}</h3>
      <p>${esc([book.level,book.teacher,book.className].filter(Boolean).join(' · '))}</p>
      <div class="vt-row">
        <button class="btn" data-print="test" ${rows ? '' : 'disabled'}>시험지</button>
        <button class="btn" data-print="answers" ${rows ? '' : 'disabled'}>정답지</button>
      </div>
      <form id="vt-class" class="vt-row"><select name="target" aria-label="배정할 반" required>
        ${option('','반 선택')}${classes.map(name => option(name,name)).join('')}</select>
        <button class="btn">반 배정</button>
      </form>
      <p>배정 · ${targets.map(a => esc(a.targetType === '학생' ? studentById(a.studentId)?.name || '이전 학생' : a.targetValue)).join(', ') || '없음'}</p>
      ${rows ? `<div class="vocab-word-table"><table><thead><tr><th>번호</th><th>단어</th><th>뜻</th><th>품사</th><th>예문</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p>교재명만 등록한 단어책입니다.</p>'}`;
    el('vocab-detail').onclick = event => {
      if (event.target.dataset.print) printVocabulary(book.id, event.target.dataset.print === 'answers');
    };
    el('vt-class').onsubmit = async event => {
      event.preventDefault();
      const name = event.target.elements.target.value;
      if (targets.some(a => a.targetType === '반' && a.targetValue === name)) return toast('이미 배정된 반입니다.');
      if (!await persist({assignments:[assign(book,null,name)]},book.id)) {
        status.textContent = '반 배정에 실패했습니다. Supabase 연결을 확인해주세요.';
        return;
      }
      toast('반에 교재를 배정했습니다.');
    };
  }

  studentSelect.onchange = () => {
    fillBooks();
    renderCalendar();
  };
  bookButton.onclick = el('vt-assign').onclick = () => openBookPicker();
  el('vt-add').onclick = () => examForm();
  el('vt-close').onclick = () => dialog.close();
  el('vt-today').onclick = () => { day = now(); renderCalendar(); };
  for (const [id,offset] of [['vt-prev',-1],['vt-next',1]]) {
    el(id).onclick = () => {
      const month = new Date(day.slice(0,7)+'-01');
      month.setUTCMonth(month.getUTCMonth()+offset);
      day = dateISO(month);
      renderCalendar();
    };
  }
  el('vt-days').onclick = event => {
    const button = event.target.closest('[data-date]');
    if (!button) return;
    day = button.dataset.date;
    renderCalendar();
    el('vt-days').querySelector('[aria-pressed="true"]').focus({preventScroll:true});
  };
  for (const id of ['vt-detail','vt-review']) {
    el(id).onclick = event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-add')) examForm();
      if (button.dataset.review) reviewForm(history().find(r => r.id === button.dataset.review));
    };
  }
  el('vocab-search').oninput = renderLibrary;
  el('vocab-list').onclick = event => {
    const button = event.target.closest('[data-book]');
    if (!button) return;
    state.selectedVocabularyBook = button.dataset.book;
    renderLibrary();
  };
  el('open-vocab-dialog').onclick = openVocabularyDialog;
  el('close-vocab-dialog').onclick = el('cancel-vocab-dialog').onclick = closeVocabularyDialog;
  vocabularyForm.onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(vocabularyForm));
    try {
      const book = {
        id:'vb'+crypto.randomUUID(), title:data.title.trim(), level:data.level.trim(),
        textbook:data.textbook.trim(), unit:data.unit.trim(), teacher:data.teacher.trim(),
        className:data.className.trim(), createdAt:now(), words:parseVocabularyWords(data.words)
      };
      if (!book.title) throw new Error('단어책 이름을 입력해주세요.');
      const batch = {books:[book], assignments:[]};
      if (isAssignedClassName(book.className) && students.some(s => s.className === book.className)) {
        batch.assignments.push(assign(book,null,book.className));
      }
      if (!await persist(batch,book.id)) throw new Error('Supabase 저장에 실패했습니다. 연결을 확인해주세요.');
      state.selectedVocabularyBook = book.id;
      el('vocab-search').value = '';
      if (!ready) return;
      renderLibrary();
      if (selectedStudent() && assigned(selectedStudent(),book)) {
        fillBooks(book.id);
        renderCalendar();
      }
      if (selectedStudent() && !assigned(selectedStudent(),book) && active(selectedStudent())) {
        openBookPicker(book.id);
      } else {
        el('vt-library').open = true;
        toast('단어책을 저장했습니다.');
      }
    } catch (error) {
      vocabularyFormError.textContent = error.message;
      vocabularyFormError.classList.add('show');
    }
  };
  return {render:refresh};
})();
