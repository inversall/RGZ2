// Все запросы к бэкенду выполняются через JSON-RPC: POST /rgz/json-rpc-api/

let user = null;                    // текущий пользователь (null — гость)
let products = [];                  // каталог
let cart = {items: [], total: 0};   // корзина
let orders = [];                    // история заказов


//  вспомогательное

function byId(id) {
    return document.getElementById(id);
}

// создаёт элемент с классом и текстом
function makeEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className)
        el.className = className;
    if (text !== undefined)
        el.innerText = text;
    return el;
}

function formatPrice(value) {
    return Number(value).toLocaleString('ru-RU') + ' ₽';
}

function showToast(message, type) {
    const toast = makeEl('div', 'toast ' + type, message);
    byId('toastContainer').append(toast);
    setTimeout(function() {
        toast.remove();
    }, 3000);
}


//  JSON-RPC

// отправляет запрос и возвращает promise с ответом сервера (result или error)
function rpc(method, params) {
    const json = {
        'jsonrpc': '2.0',
        'method': method,
        'params': params || {},
        'id': Math.round(Math.random() * 1000)
    };

    return fetch('/rgz/json-rpc-api/', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(json)
    })
    .then(function(response) {
        return response.json();
    })
    .catch(function() {
        return {error: {code: -1, message: 'Ошибка сети. Проверьте подключение.'}};
    });
}

function handleError(error) {
    switch (error.code) {
        case 1:
            // сессия закончилась или пользователь не входил
            user = null;
            cart = {items: [], total: 0};
            renderAuth();
            renderCart();
            showToast('Войдите, чтобы продолжить', 'warn');
            openAuthModal('login');
            break;
        default:
            showToast(error.message, 'error');
    }
}


//  загрузка данных

function loadProducts() {
    return rpc('getProducts')
    .then(function(data) {
        if (data.error) {
            handleError(data.error);
            return;
        }
        products = data.result;
        renderCategories();
        renderProducts();
    });
}

function loadMe() {
    return rpc('me')
    .then(function(data) {
        user = data.result.authenticated ? data.result.user : null;
        renderAuth();
    });
}

function loadCart() {
    if (!user) {
        cart = {items: [], total: 0};
        renderCart();
        return Promise.resolve();
    }
    return rpc('cart.get')
    .then(function(data) {
        if (data.error) {
            handleError(data.error);
            return;
        }
        cart = data.result;
        renderCart();
    });
}

function loadOrders() {
    if (!user) {
        orders = [];
        renderOrders();
        return Promise.resolve();
    }
    return rpc('orders.list')
    .then(function(data) {
        if (data.error) {
            handleError(data.error);
            return;
        }
        orders = data.result;
        renderOrders();
    });
}


//  отрисовка

function renderAuth() {
    const loggedIn = user !== null;

    byId('userPill').classList.toggle('logged-in', loggedIn);
    byId('userPillText').innerText = loggedIn ? user.full_name : 'Гость';

    byId('btnLoginOpen').classList.toggle('hidden', loggedIn);
    byId('btnRegisterOpen').classList.toggle('hidden', loggedIn);
    byId('btnLogout').classList.toggle('hidden', !loggedIn);
    byId('btnDeleteAccount').classList.toggle('hidden', !loggedIn);

    byId('accountName').innerText = loggedIn ? user.full_name : 'Гость';
    byId('accountMeta').innerText = loggedIn
        ? 'Вы вошли как ' + user.login + '. Теперь вы можете добавлять товары в корзину, оформлять покупки и управлять аккаунтом.'
        : 'Войдите, чтобы добавлять товары в корзину и оформлять покупки.';

    byId('cartGuestNote').classList.toggle('hidden', loggedIn);
    byId('cartLayout').classList.toggle('hidden', !loggedIn);
    byId('ordersGuestNote').classList.toggle('hidden', loggedIn);
}

// заполняет список категорий для фильтра
function renderCategories() {
    const select = byId('categoryFilter');
    const current = select.value;

    select.innerHTML = '';
    const all = makeEl('option', '', 'Все категории');
    all.value = 'all';
    select.append(all);

    const used = [];
    for (let i = 0; i < products.length; i++) {
        const category = products[i].category;
        if (!used.includes(category)) {
            used.push(category);
            const option = makeEl('option', '', category);
            option.value = category;
            select.append(option);
        }
    }

    if (current && (current === 'all' || used.includes(current)))
        select.value = current;
}

// товары с учётом поиска и выбранной категории
function renderProducts() {
    const query = byId('searchInput').value.trim().toLowerCase();
    const category = byId('categoryFilter').value;

    const grid = byId('productsGrid');
    grid.innerHTML = '';
    let count = 0;

    for (let i = 0; i < products.length; i++) {
        const p = products[i];

        const matchQuery = query === '' ||
            p.name.toLowerCase().includes(query) ||
            p.description.toLowerCase().includes(query);
        const matchCategory = category === 'all' || p.category === category;
        if (!matchQuery || !matchCategory)
            continue;
        count++;

        const card = makeEl('article', 'product-card');

        const media = makeEl('div', 'product-media');
        const img = document.createElement('img');
        img.src = p.image_url;
        img.alt = p.name;
        img.loading = 'lazy';
        media.append(img, makeEl('span', 'product-category', p.category));

        const body = makeEl('div', 'product-body');
        const bottom = makeEl('div', 'product-bottom');

        const price = makeEl('div', 'product-price', Number(p.price).toLocaleString('ru-RU') + ' ');
        price.append(makeEl('span', '', '₽'));

        const addButton = makeEl('button', 'btn btn-primary btn-add', 'В корзину');
        addButton.onclick = function() {
            addToCart(p.id, addButton);
        };

        bottom.append(price, addButton);
        body.append(makeEl('h3', 'product-name', p.name),
                    makeEl('p', 'product-desc', p.description),
                    bottom);
        card.append(media, body);
        grid.append(card);
    }

    byId('productsEmpty').classList.toggle('hidden', count !== 0);
}

function renderCart() {
    let count = 0;
    for (let i = 0; i < cart.items.length; i++)
        count += cart.items[i].quantity;

    byId('cartBadge').innerText = count;
    byId('summaryCount').innerText = count;
    byId('summaryTotal').innerText = formatPrice(cart.total);

    const list = byId('cartItems');
    list.innerHTML = '';

    if (!user) {
        byId('cartEmpty').classList.add('hidden');
        return;
    }

    byId('cartEmpty').classList.toggle('hidden', cart.items.length !== 0);
    byId('cartSummary').classList.toggle('hidden', cart.items.length === 0);

    for (let i = 0; i < cart.items.length; i++) {
        const item = cart.items[i];

        const row = makeEl('div', 'cart-item');

        const img = makeEl('img', 'cart-item-img');
        img.src = item.image_url;
        img.alt = item.name;

        const minus = makeEl('button', 'qty-btn', '−');
        minus.onclick = function() {
            changeQuantity(item, -1);
        };
        const plus = makeEl('button', 'qty-btn', '+');
        plus.onclick = function() {
            changeQuantity(item, 1);
        };
        const quantity = makeEl('div', 'qty-control');
        quantity.append(minus, makeEl('span', 'qty-val', item.quantity), plus);

        const removeButton = makeEl('button', 'btn-remove', 'Удалить');
        removeButton.onclick = function() {
            removeFromCart(item.id);
        };

        const controls = makeEl('div', 'cart-item-controls');
        controls.append(quantity, removeButton);

        const info = makeEl('div', 'cart-item-info');
        info.append(makeEl('div', 'cart-item-name', item.name),
                    makeEl('div', 'cart-item-meta', item.category + ' · ' + formatPrice(item.price) + ' за шт.'),
                    controls);

        const right = makeEl('div', 'cart-item-right');
        right.append(makeEl('div', 'cart-line-total', formatPrice(item.line_total)));

        row.append(img, info, right);
        list.append(row);
    }
}

function renderOrders() {
    const list = byId('ordersList');
    list.innerHTML = '';

    if (!user) {
        byId('ordersEmpty').classList.add('hidden');
        return;
    }
    byId('ordersEmpty').classList.toggle('hidden', orders.length !== 0);

    for (let i = 0; i < orders.length; i++) {
        const order = orders[i];

        const title = makeEl('div');
        title.append(makeEl('div', 'order-title', 'Заказ №' + order.id),
                     makeEl('div', 'order-date', order.created_at));

        const head = makeEl('div', 'order-head');
        head.append(title, makeEl('div', 'order-total', formatPrice(order.total_price)));

        const lines = makeEl('div', 'order-items');
        for (let j = 0; j < order.items.length; j++) {
            const item = order.items[j];
            const line = makeEl('div', 'order-line');
            line.append(makeEl('span', 'order-line-name', item.product_name + ' × ' + item.quantity),
                        makeEl('span', 'order-line-sum', formatPrice(item.price * item.quantity)));
            lines.append(line);
        }

        const card = makeEl('div', 'order-card');
        card.append(head, lines);
        list.append(card);
    }
}


//  переключение разделов

function showView(view) {
    const views = ['catalog', 'cart', 'orders'];
    for (let i = 0; i < views.length; i++) {
        byId('view-' + views[i]).classList.toggle('hidden', views[i] !== view);
        byId('nav-' + views[i]).classList.toggle('active', views[i] === view);
    }

    // большой блок вверху показываем только в каталоге
    byId('heroSection').classList.toggle('hidden', view !== 'catalog');

    if (view === 'cart')
        loadCart();
    if (view === 'orders')
        loadOrders();
}


// ---------------------------------------------------------------- корзина

function addToCart(productId, button) {
    if (!user) {
        showToast('Войдите, чтобы добавить товар в корзину', 'warn');
        openAuthModal('login');
        return;
    }

    button.disabled = true;
    rpc('cart.add', {product_id: productId, quantity: 1})
    .then(function(data) {
        if (data.error) {
            button.disabled = false;
            handleError(data.error);
            return;
        }
        showToast('Товар добавлен в корзину', 'success');
        button.innerText = 'Добавлено';
        setTimeout(function() {
            button.innerText = 'В корзину';
            button.disabled = false;
        }, 900);
        return loadCart();
    });
}

function removeFromCart(cartItemId) {
    rpc('cart.remove', {cart_item_id: cartItemId})
    .then(function(data) {
        if (data.error) {
            handleError(data.error);
            return;
        }
        showToast('Товар удалён из корзины', 'success');
        return loadCart();
    });
}

function changeQuantity(item, delta) {
    const newQuantity = item.quantity + delta;

    if (newQuantity < 1) {
        removeFromCart(item.id);
        return;
    }
    if (newQuantity > 99) {
        showToast('Максимум 99 штук', 'warn');
        return;
    }

    rpc('cart.update', {cart_item_id: item.id, quantity: newQuantity})
    .then(function(data) {
        if (data.error)
            handleError(data.error);
        return loadCart();
    });
}

function clearCart() {
    if (!user) {
        openAuthModal('login');
        return;
    }
    if (cart.items.length === 0) {
        showToast('Корзина уже пуста', 'warn');
        return;
    }
    if (!confirm('Очистить корзину? Все товары будут удалены.'))
        return;

    rpc('cart.clear')
    .then(function(data) {
        if (data.error) {
            handleError(data.error);
            return;
        }
        showToast('Корзина очищена', 'success');
        return loadCart();
    });
}

function checkout() {
    if (!user) {
        openAuthModal('login');
        return;
    }
    if (cart.items.length === 0) {
        showToast('Корзина пуста', 'warn');
        return;
    }
    if (!confirm('Оформить покупку на сумму ' + formatPrice(cart.total) + '? После оформления корзина будет очищена.'))
        return;

    rpc('checkout')
    .then(function(data) {
        if (data.error) {
            handleError(data.error);
            return;
        }
        showToast('Заказ №' + data.result.order_id + ' на сумму ' + formatPrice(data.result.total) + ' оформлен', 'success');
        showView('orders');
        return loadCart();
    });
}


//  авторизация

function openAuthModal(tab) {
    byId('authModal').classList.remove('hidden');
    setAuthTab(tab);
    byId('loginError').innerText = '';
    byId('registerError').innerText = '';
}

function closeAuthModal() {
    byId('authModal').classList.add('hidden');
    byId('loginForm').reset();
    byId('registerForm').reset();
}

// клик по тёмному фону вокруг окна закрывает его
function closeAuthModalByOverlay(event) {
    if (event.target === byId('authModal'))
        closeAuthModal();
}

function setAuthTab(tab) {
    const isLogin = tab === 'login';
    byId('tabLogin').classList.toggle('active', isLogin);
    byId('tabRegister').classList.toggle('active', !isLogin);
    byId('loginForm').classList.toggle('hidden', !isLogin);
    byId('registerForm').classList.toggle('hidden', isLogin);
}

function sendLogin(event) {
    event.preventDefault();
    const login = byId('loginLogin').value.trim();
    const password = byId('loginPassword').value;
    const errorBox = byId('loginError');
    errorBox.innerText = '';

    if (login === '' || password === '') {
        errorBox.innerText = 'Введите логин и пароль';
        return;
    }

    rpc('login', {login: login, password: password})
    .then(function(data) {
        if (data.error) {
            errorBox.innerText = data.error.message;
            return;
        }
        user = data.result.user;
        closeAuthModal();
        renderAuth();
        showToast('Вы вошли в аккаунт', 'success');
        return loadCart();
    });
}

function sendRegister(event) {
    event.preventDefault();
    const fullName = byId('regFullName').value.trim();
    const login = byId('regLogin').value.trim();
    const password = byId('regPassword').value;
    const password2 = byId('regPassword2').value;
    const errorBox = byId('registerError');
    errorBox.innerText = '';

    // на клиенте проверяем то же, что и на сервере, чтобы не гонять лишние запросы
    if (!/^[A-Za-zА-Яа-яЁё0-9 .,'-]{2,80}$/.test(fullName)) {
        errorBox.innerText = 'Имя: 2-80 символов (буквы, цифры, пробел, . , \' -)';
        return;
    }
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(login)) {
        errorBox.innerText = 'Логин: 3-32 символа, только латиница, цифры и . _ -';
        return;
    }
    if (!/^[A-Za-z0-9!@#$%^&*()_+=\[\]{};:,.?\/-]{6,64}$/.test(password)) {
        errorBox.innerText = 'Пароль: 6-64 символа, латиница, цифры и знаки препинания';
        return;
    }
    if (password !== password2) {
        errorBox.innerText = 'Пароли не совпадают';
        return;
    }

    rpc('register', {login: login, password: password, full_name: fullName})
    .then(function(data) {
        if (data.error) {
            errorBox.innerText = data.error.message;
            return;
        }
        user = data.result.user;
        closeAuthModal();
        renderAuth();
        showToast('Регистрация успешна. Добро пожаловать!', 'success');
        return loadCart();
    });
}

function logout() {
    rpc('logout')
    .then(function() {
        user = null;
        cart = {items: [], total: 0};
        orders = [];
        renderAuth();
        renderCart();
        renderOrders();
        showView('catalog');
        showToast('Вы вышли из аккаунта', 'success');
    });
}

function deleteAccount() {
    if (!confirm('Удалить аккаунт? Корзина и история заказов будут удалены без возможности восстановления.'))
        return;

    rpc('deleteAccount')
    .then(function(data) {
        if (data.error) {
            handleError(data.error);
            return;
        }
        user = null;
        cart = {items: [], total: 0};
        orders = [];
        renderAuth();
        renderCart();
        renderOrders();
        showView('catalog');
        showToast('Аккаунт удалён', 'success');
    });
}


//  запуск

function init() {
    showView('catalog');
    loadProducts();
    loadMe().then(loadCart);

    // Esc закрывает окно входа
    document.onkeydown = function(event) {
        if (event.key === 'Escape')
            closeAuthModal();
    };
}
