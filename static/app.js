async function loadColumns() {
    const response = await fetch('/columns');
    const columns = await response.json();
    const select = document.getElementById('column');
    columns.forEach(col => {
        const option = document.createElement('option');
        option.value = option.textContent = col;
        select.appendChild(option);
    });

    // Add event listener for when column is chosen
    select.addEventListener('change', fetchColumnRange);
}

async function fetchColumnRange() {
    const column = document.getElementById('column').value;
    const response = await fetch(`/column-range?column=${encodeURIComponent(column)}`);
    const range = await response.json();
    document.getElementById('min').value = range.min;
    document.getElementById('max').value = range.max;
}

async function queryData() {
    const column = document.getElementById('column').value;
    const min = document.getElementById('min').value;
    const max = document.getElementById('max').value;
    const response = await fetch(`/filter-data?column=${encodeURIComponent(column)}&min=${min}&max=${max}`);
    const data = await response.json();
    document.getElementById('results').textContent = JSON.stringify(data, null, 2);
}

loadColumns();